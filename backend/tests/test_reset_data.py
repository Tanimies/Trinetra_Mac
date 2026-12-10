"""The reset tool, on temporary databases only (never the real one)."""
from __future__ import annotations

import json
import sqlite3
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import reset_data  # noqa: E402


def make_db(path: Path) -> Path:
    c = sqlite3.connect(path)
    c.executescript("""
    create table users (id varchar primary key, full_name varchar, username varchar, role varchar);
    create table sessions (id varchar primary key, user_id varchar references users(id));
    create table alembic_version (version_num varchar);
    create table audit_logs (id varchar primary key, actor_user_id varchar references users(id), actor_name varchar, event_type varchar not null, target_type varchar, target_id varchar,
        outcome varchar not null, reason varchar not null, request_id varchar not null, metadata_json text not null, created_at datetime not null);
    create table runs (id varchar primary key, status varchar);
    create table scenarios (id varchar primary key, owner_user_id varchar references users(id));
    create table scenario_versions (id varchar primary key, scenario_id varchar references scenarios(id), sandbox_run_id varchar references runs(id));
    create table mission_deployments (id varchar primary key, scenario_version_id varchar references scenario_versions(id));
    create table experiments (id varchar primary key);
    insert into users values ('u1', 'Walk General', 'walkgeneral', 'GENERAL');
    insert into sessions values ('s1', 'u1');
    insert into alembic_version values ('abc123');
    insert into audit_logs values ('a1', 'u1', 'x', 'login', null, null, 'success', 'ok', 'r1', '{}', '2026-11-01 10:00:00');
    insert into runs values ('r1', 'done');
    insert into scenarios values ('sc1', 'u1');
    insert into scenario_versions values ('v1', 'sc1', 'r1');
    insert into mission_deployments values ('d1', 'v1');
    insert into experiments values ('e1');
    """)
    c.commit(); c.close()
    return path


def counts(path: Path) -> dict:
    c = sqlite3.connect(path)
    try:
        return {n: c.execute(f"select count(*) from {n}").fetchone()[0] for n in reset_data.table_names(c)}
    finally:
        c.close()


def test_the_dry_run_lists_the_tables_in_foreign_key_order_and_changes_nothing(tmp_path, capsys):
    db = make_db(tmp_path / "t.db")
    before = db.read_bytes()
    result = reset_data.run(db, by="me", dry_run=True, confirm=False, ports=(), backup_root=tmp_path / "bk", exports=tmp_path / "ex")
    out = capsys.readouterr().out
    assert db.read_bytes() == before and not (tmp_path / "bk").exists()
    assert result["clear"].index("mission_deployments") < result["clear"].index("scenario_versions") < result["clear"].index("scenarios")
    assert result["clear"].index("scenario_versions") < result["clear"].index("runs")
    assert set(result["keep"]) == {"users", "sessions", "alembic_version"} and "DRY RUN" in out and "mission_deployments" in out


def test_it_refuses_to_run_while_a_backend_answers(tmp_path, monkeypatch):
    db = make_db(tmp_path / "t.db")
    monkeypatch.setattr(reset_data, "backend_running", lambda ports: [8000])
    with pytest.raises(reset_data.ResetError, match="Stop the website first"):
        reset_data.run(db, by="me", dry_run=False, confirm=True, ports=(8000,), backup_root=tmp_path / "bk", exports=tmp_path / "ex")
    assert counts(db)["runs"] == 1


def test_without_confirm_nothing_is_deleted(tmp_path):
    db = make_db(tmp_path / "t.db")
    with pytest.raises(reset_data.ResetError, match="--confirm"):
        reset_data.run(db, by="me", dry_run=False, confirm=False, ports=(), backup_root=tmp_path / "bk", exports=tmp_path / "ex")
    assert counts(db)["runs"] == 1 and not (tmp_path / "bk").exists()


def test_a_real_run_backs_up_verifies_clears_in_order_and_restarts_the_audit_log(tmp_path, monkeypatch):
    db = make_db(tmp_path / "t.db")
    exports = tmp_path / "ex"; (exports / "doctor_logs").mkdir(parents=True); (exports / "a.xlsx").write_bytes(b"data"); (exports / "doctor_logs" / "d.txt").write_text("log")
    monkeypatch.setattr(reset_data, "backup_last_home", lambda target: {"path": None, "note": "test"})
    report = reset_data.run(db, by="walkgeneral", dry_run=False, confirm=True, ports=(), backup_root=tmp_path / "bk", exports=exports)
    folder = Path(report["backup_folder"])
    assert folder.parent == tmp_path / "bk" and folder.name.startswith("reset-")
    assert counts(folder / "trinetra.db")["runs"] == 1 and (folder / "exports" / "a.xlsx").read_bytes() == b"data" and (folder / "doctor_logs" / "d.txt").exists()
    assert report["database"]["sha256"] and (folder / "reset_report.json").is_file()
    after = counts(db)
    assert after["users"] == 1 and after["sessions"] == 1 and after["alembic_version"] == 1                 # kept
    assert all(after[name] == 0 for name in ("runs", "scenarios", "scenario_versions", "mission_deployments", "experiments"))
    assert after["audit_logs"] == 1
    row = sqlite3.connect(db).execute("select event_type, reason, actor_name from audit_logs").fetchone()
    assert row[0] == "data_reset" and row[1].startswith("Fresh start: data reset by walkgeneral on ") and row[2] == "Walk General"
    assert report["deleted_rows"]["audit_logs"] == 1 and json.loads((folder / "reset_report.json").read_text())["by"] == "walkgeneral"


def test_a_failed_backup_check_deletes_nothing(tmp_path, monkeypatch):
    db = make_db(tmp_path / "t.db")
    monkeypatch.setattr(reset_data, "backup_last_home", lambda target: {"path": None})
    real = reset_data.table_counts

    def fake(connection, names):                                                   # the copy (trinetra.db) never has the same counts as the original
        result = real(connection, names)
        return {**result, "runs": 99} if connection.execute("pragma database_list").fetchone()[2].endswith("trinetra.db") else result
    monkeypatch.setattr(reset_data, "table_counts", fake)
    with pytest.raises(reset_data.ResetError, match="could not be verified"):
        reset_data.run(db, by="me", dry_run=False, confirm=True, ports=(), backup_root=tmp_path / "bk", exports=tmp_path / "ex")
    monkeypatch.undo()
    assert counts(db)["runs"] == 1
