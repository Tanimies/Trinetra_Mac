"""Implement during a flight, the running/completed states, the injection audit, Re-arm and the "reported GPS" offsets (all software-only, on the monitor's copy)."""
from __future__ import annotations

import numpy as np
import pytest

from app.persistence.database import get_attack_experiment
from app.security import audit_history
from app.research import live_experiments as live
from test_attack_lab import experiment, saved_plan
from test_live_experiments import armed, attack, clean_runner, start_run, window  # noqa: F401  (clean_runner is the autouse fixture)


def events(kind):
    return audit_history(limit=100, offset=0, event_type=kind)[0]


def test_the_reported_offset_is_published_only_while_the_attack_is_on():
    start_run([armed([attack()])])                       # offset of 50 m east from 10 s for 20 s
    t, position, velocity = window(count=10)             # ends at 4.5 s: not started
    live.apply_to_window("px4-1", t, position, velocity)
    assert live.active_attacks() == []
    t, position, velocity = window(count=40)             # ends at 19.5 s: on
    _p, _v, attacked = live.apply_to_window("px4-1", t, position, velocity)
    (entry,) = live.active_attacks()
    assert attacked and entry["aircraft_id"] == "px4-1" and entry["type"] == "offset" and abs(entry["offset_m"] - 50) < 0.5 and abs(entry["offset_east_m"] - 50) < 0.5
    assert 8 <= entry["remaining_s"] <= 11 and "schedule" not in entry
    t, position, velocity = window(count=70)             # ends at 34.5 s: over
    live.apply_to_window("px4-1", t, position, velocity)
    assert live.active_attacks() == []


def test_implement_arms_into_a_running_flight_moving_a_passed_start_to_now(general_client, monkeypatch):
    client, headers = general_client
    scenario_id, version_id = saved_plan(client, title="Mid flight")
    made = client.post("/api/attack-lab/experiments", json=experiment(scenario_id, version_id, status="ready")).json()
    flying = [{"id": "run-x", "deployment_id": "dep-x", "scenario_id": scenario_id, "scenario_version_id": version_id, "aircraft_id": "px4-1"}]
    monkeypatch.setattr(live, "active_mission_executions", lambda: flying)
    monkeypatch.setattr(live, "_flight_time", lambda aircraft: 90.0)             # the attack's start (20 s) is long past
    monkeypatch.setattr(live, "_start_ticker", lambda: None)
    answer = client.post(f"/api/attack-lab/experiments/{made['id']}/implement", json={"enabled": True}).json()
    assert answer["status"] == "implemented" and answer["message"].startswith("Armed into the running flight. Start moved to now for px4-1")
    (run,) = live._runs.values()
    assert run.experiments[0].attacks[0].start_s == 93.0 and run.experiments[0].attacks[0].duration_s == 40
    assert get_attack_experiment(made["id"])["config"]["attacks"][0]["start_s"] == 20      # the stored experiment is not changed
    again = client.post(f"/api/attack-lab/experiments/{made['id']}/implement", json={"enabled": True}).json()
    assert again["message"] == "Already armed in the running flight." and len(live._runs) == 1 and len(next(iter(live._runs.values())).experiments) == 1

    run.reached_t["px4-1"] = 100.0
    live._track(run)
    assert client.get(f"/api/attack-lab/experiments/{made['id']}").json()["run"]["state"] == "running"
    run.reached_t["px4-1"] = 140.0
    live._track(run)
    shown = client.get(f"/api/attack-lab/experiments/{made['id']}").json()
    assert shown["status"] == "completed" and shown["run"]["state"] == "completed"
    assert len(events("attack_injection_started")) == 1 and len(events("attack_injection_ended")) == 1

    back = client.post(f"/api/attack-lab/experiments/{made['id']}/rearm", json={}).json()
    assert back["status"] == "ready" and back["run"]["state"] == "ready" and len(events("attack_experiment_rearmed")) == 1
    assert all(item.id != made["id"] for item in next(iter(live._runs.values())).experiments)


def test_without_a_flight_it_says_the_attack_starts_with_the_mission(general_client):
    client, _ = general_client
    scenario_id, version_id = saved_plan(client, title="Not flying")
    made = client.post("/api/attack-lab/experiments", json=experiment(scenario_id, version_id, status="ready")).json()
    answer = client.post(f"/api/attack-lab/experiments/{made['id']}/implement", json={"enabled": True}).json()
    assert "No flight of this mission is running" in answer["message"] and answer["run"] == {"state": "armed", "starts_in_s": None, "in_flight": False}


def test_a_stopped_simulator_is_not_a_running_flight(monkeypatch):
    """The telemetry store keeps its last samples after the simulator stops; Implement must not call that a running flight."""
    from app import research_routes

    inputs = {"flight_start_t": 10.0, "gps": [[100.0]], "armed_for_seconds": 90.0, "telemetry_age_seconds": 0.2}
    monkeypatch.setattr(research_routes, "telemetry_store", type("Store", (), {"detector_inputs": lambda self, aircraft: inputs})())
    assert live._flight_time("px4-1") == 90.0
    inputs["telemetry_age_seconds"] = 30.0
    assert live._flight_time("px4-1") is None
