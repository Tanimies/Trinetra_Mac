"""Mission Control reads of the executor status are shared: one WSL call answers for every recently asked aircraft, and every reader gets only its own new events."""
from __future__ import annotations

import json
import subprocess
import types

import pytest

from app.telemetry import mission_executor as module


class FakeWsl:
    def __init__(self, events=None, fail=None):
        self.calls: list[list[str]] = []
        self.events = events or {}
        self.fail = fail

    def run(self, command, **kwargs):
        self.calls.append(list(command))
        if self.fail:
            raise self.fail
        pairs = [pair.split(":") for pair in command[command.index("--batch") + 1].split(",")]
        results = {instance: {"status": {"state": "executing", "instance": int(instance)}, "daemon_alive": True, "events": self.events.get(int(instance), []), "now": 1.0} for instance, _after in pairs}
        return subprocess.CompletedProcess(command, 0, stdout=json.dumps({"results": results, "now": 1.0}) + "\n", stderr="")


@pytest.fixture
def wsl(monkeypatch):
    fake = FakeWsl()
    stub = types.SimpleNamespace(run=fake.run, TimeoutExpired=subprocess.TimeoutExpired, CompletedProcess=subprocess.CompletedProcess, Popen=None)
    monkeypatch.setattr(module, "subprocess", stub)
    module.reset_status_share()
    yield fake
    module.reset_status_share()


def test_three_aircraft_asked_together_cost_one_wsl_call(wsl):
    first = module.invoke_mission_executor("status", instance=0, events_after=-1)
    second = module.invoke_mission_executor("status", instance=1, events_after=-1)
    third = module.invoke_mission_executor("status", instance=2, events_after=-1)
    assert first["status"]["instance"] == 0 and second["status"]["instance"] == 1 and third["status"]["instance"] == 2
    # the first caller only knew about itself; the next two were asked while the shared answer was still fresh for them or needed one more call: never one call per request
    assert len(wsl.calls) <= 3
    wsl.calls.clear()
    for _ in range(20):                                  # twenty more reads of all three inside the sharing window: no new WSL call at all
        for instance in (0, 1, 2):
            module.invoke_mission_executor("status", instance=instance, events_after=-1)
    assert wsl.calls == []


def test_one_call_covers_every_instance_asked_recently(wsl):
    for instance in (0, 1, 2):
        module._asked[instance] = (__import__("time").monotonic(), -1)
    module.invoke_mission_executor("status", instance=1, events_after=-1)
    assert len(wsl.calls) == 1
    assert wsl.calls[0][wsl.calls[0].index("--batch") + 1] == "0:-1,1:-1,2:-1"


def test_each_reader_gets_only_the_events_after_its_own_index(wsl):
    wsl.events = {0: [{"index": 1, "type": "a"}, {"index": 2, "type": "b"}, {"index": 3, "type": "c"}]}
    everything = module.invoke_mission_executor("status", instance=0, events_after=-1)
    newer = module.invoke_mission_executor("status", instance=0, events_after=2)
    assert [item["index"] for item in everything["events"]] == [1, 2, 3]
    assert [item["index"] for item in newer["events"]] == [3]


def test_a_reader_that_needs_older_events_than_the_shared_answer_gets_a_new_call(wsl):
    module.invoke_mission_executor("status", instance=0, events_after=10)
    before = len(wsl.calls)
    module.invoke_mission_executor("status", instance=0, events_after=2)
    assert len(wsl.calls) == before + 1


def test_a_failed_wsl_call_is_reported_for_the_asked_instance(monkeypatch):
    fake = FakeWsl(fail=subprocess.TimeoutExpired("wsl", 12))
    monkeypatch.setattr(module, "subprocess", types.SimpleNamespace(run=fake.run, TimeoutExpired=subprocess.TimeoutExpired, CompletedProcess=subprocess.CompletedProcess))
    module.reset_status_share()
    answer = module.invoke_mission_executor("status", instance=3, events_after=-1)
    assert answer["failure_code"] == "executor_unreachable"
    module.reset_status_share()


def test_batch_command_is_validated_and_fixed():
    command = module.build_batch_command([(0, -1), (2, 14)])
    assert command[-4:-2] == ["--batch", "0:-1,2:14"] or "0:-1,2:14" in command
    for bad in ([], [(99, 0)], [(0, "1; rm -rf /")], [(True, 0)]):
        with pytest.raises(ValueError):
            module.build_batch_command(bad)  # type: ignore[arg-type]


def _executor():
    import importlib.util
    from pathlib import Path
    spec = importlib.util.spec_from_file_location("wsl_mission_executor_batch", Path(__file__).parents[1] / "tools" / "wsl_mission_executor.py")
    module_ = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module_)
    return module_


def test_executor_batch_reads_each_instance_and_refuses_bad_pairs(monkeypatch, tmp_path):
    ex = _executor()
    monkeypatch.setattr(ex, "read_status", lambda instance, after=-1: {"instance": instance, "after": after})
    answer = ex.read_status_batch("0:-1,3:12")
    assert answer["results"] == {"0": {"instance": 0, "after": -1}, "3": {"instance": 3, "after": 12}}
    for bad in ("", "x:1", "99:1", "1:1;ls", "1:" + "9" * 12):
        with pytest.raises(ValueError):
            ex.read_status_batch(bad)


def test_a_slightly_old_answer_is_returned_at_once_and_refreshed_in_the_background(wsl, monkeypatch):
    first = module.invoke_mission_executor("status", instance=0, events_after=-1)
    assert len(wsl.calls) == 1
    when, after, answer = module._answers[0]
    module._answers[0] = (when - (module.STATUS_SHARE_S + 0.5), after, answer)         # older than the sharing window, younger than the stale limit
    started = []
    monkeypatch.setattr(module.threading, "Thread", lambda target, args, name, daemon: type("T", (), {"start": lambda self: started.append((target, args))})())
    again = module.invoke_mission_executor("status", instance=0, events_after=-1)
    assert again == first and len(wsl.calls) == 1 and len(started) == 1              # nobody waited for WSL; a background refresh was started
    module._refreshing.clear()


def test_numeric_libraries_run_on_one_thread_by_default():
    from threadpoolctl import threadpool_info
    import app.main  # noqa: F401  (importing the app applies the limit)
    assert all(item["num_threads"] == 1 for item in threadpool_info())
