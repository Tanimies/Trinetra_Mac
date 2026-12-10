"""Move the seeded J&K attack experiments to the early start times of seed_jk_missions.py, IN PLACE. Missions, plans, flights and history are not touched.

    python tools/retime_attacks.py                         dry run: the table of old and new start/end per experiment; nothing is changed
    python tools/retime_attacks.py --apply --by <username>  back up the database (verified), update the experiments, write audit entries

Refuses while a backend answers on ports 8000 or 8003 (stop the website first). It works on the database directly, so no password is needed. For each seeded experiment it
sets the new start and duration and the matching name; an experiment pinned to an older saved version of its mission is moved to the latest one; one that is still switched
on (implemented) or completed goes back to ready. Experiments it does not recognise (made by hand) are left alone and listed.
"""
from __future__ import annotations

import argparse
import os
import sys
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))

import reset_data  # noqa: E402  (backup and port check are the same as the reset tool's)

KINDS = ("slow drift capture", "sudden position jump", "constant offset")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Move the seeded attack experiments to early start times (simulation data only).")
    parser.add_argument("--db", type=Path, default=reset_data.DEFAULT_DB)
    parser.add_argument("--apply", action="store_true", help="make the change (default: dry run)")
    parser.add_argument("--by", default="", help="username written to the audit entries (a General account of this database)")
    parser.add_argument("--ports", default="8000,8003", help="ports to check for a running backend (empty: do not check)")
    parser.add_argument("--backup-root", type=Path, default=reset_data.DEFAULT_BACKUP_ROOT)
    args = parser.parse_args(argv)
    os.environ["TRINETRA_DB_PATH"] = str(args.db.resolve())
    os.environ.pop("DATABASE_URL", None)
    import seed_jk_missions as seed
    from app.persistence import database
    from app.persistence.database import add_audit_event

    if Path(database.DB_PATH).resolve() != args.db.resolve() or database.DATABASE_URL.get_backend_name() != "sqlite":
        print("REFUSED: the database selected by the settings is not the file given with --db.", file=sys.stderr)
        return 2
    running = reset_data.backend_running(tuple(int(x) for x in args.ports.split(",") if x.strip()))
    if running and args.apply:
        print(f"REFUSED: a backend answers on port {', '.join(map(str, running))}. Stop the website first; nothing was changed.", file=sys.stderr)
        return 2

    from sqlalchemy import select
    from app.persistence.database import AttackExperimentRecord, ScenarioRecord, ScenarioVersionRecord, SessionLocal, UserRecord, get_attack_experiment
    import json

    with SessionLocal() as session:
        titles = {row.id: row.title for row in session.scalars(select(ScenarioRecord))}
        latest: dict[str, ScenarioVersionRecord] = {}
        for row in session.scalars(select(ScenarioVersionRecord).order_by(ScenarioVersionRecord.version_number)):
            latest[row.scenario_id] = row
        plans = {}
        for scenario_id, row in latest.items():
            config = json.loads(row.config_json)
            intent = config.get("intent") or {}
            plans[scenario_id] = (row.id, row.version_number, intent.get("mission_plan") or config.get("mission_plan"))
        ids = [row.id for row in session.scalars(select(AttackExperimentRecord).order_by(AttackExperimentRecord.created_at))]
        user = session.scalar(select(UserRecord).where(UserRecord.username == args.by)) if args.by else None
        actor = (user.id, user.full_name) if user else (None, args.by or None)
    if any(plan is None for _v, _n, plan in plans.values()):
        from app.persistence.database import get_scenario
        for scenario_id in plans:
            full = get_scenario(scenario_id, "", include_all=True)
            version = full["versions"][0]
            plans[scenario_id] = (version["id"], version["version_number"], (version.get("intent") or {}).get("mission_plan") or version["config"].get("mission_plan"))

    specs = {spec["title"]: spec for spec in seed.MISSIONS}
    changes, skipped = [], []
    for experiment_id in ids:
        record = get_attack_experiment(experiment_id)
        title = titles.get(record["scenario_id"], "?")
        if title not in specs or not record["name"].startswith(title + ":"):
            skipped.append(record["name"])
            continue
        version_id, version_number, plan = plans[record["scenario_id"]]
        kind = next((index for index, words in enumerate(KINDS) if words in record["name"]), 3)
        wanted = seed.attack_sets(specs[title], plan)[kind]
        changes.append((record, title, wanted, version_id, version_number))

    label = ("slow drift", "jump", "offset", "fourth")
    print(f"Database: {args.db}")
    print(f"{'mission':44s} {'attack':34s} {'old start-end (s)':>18s}   {'new start-end (s)':>18s}   notes")
    for record, title, wanted, version_id, version_number in changes:
        old, new = record["config"]["attacks"], wanted["attacks"]
        notes = []
        if record["scenario_version_id"] != version_id:
            notes.append(f"moved to version {version_number}")
        if record["status"] in ("implemented", "completed"):
            notes.append(f"{record['status']} -> ready")
        for index, after in enumerate(new):
            before = old[index] if index < len(old) else None
            was = f"{before['start_s']:g}-{before['start_s'] + before['duration_s']:g}" if before else "-"
            print(f"{title[:44]:44s} {(after['type'] + ' ' + after['target_aircraft'])[:34]:34s} {was:>18s}   {f'{after_start(after)}':>18s}   {'; '.join(notes) if index == 0 else ''}")
    print(f"{len(changes)} experiments to update; {len(skipped)} left alone{': ' + '; '.join(skipped) if skipped else ''}")
    if not args.apply:
        print("DRY RUN: nothing was changed.")
        return 0
    if actor[0] is None:
        print("REFUSED: --by must name an existing account of this database.", file=sys.stderr)
        return 2

    folder = args.backup_root / f"retime-{datetime.now().strftime('%Y%m%d-%H%M%S')}"
    folder.mkdir(parents=True, exist_ok=False)
    backup = reset_data.backup_database(args.db, folder)
    print(f"Backup verified: {backup['path']}")
    for record, title, wanted, version_id, _number in changes:
        config = {**record["config"], "attacks": wanted["attacks"]}
        status = "ready" if record["status"] in ("implemented", "completed") else record["status"]
        database.save_attack_experiment(record["owner_user_id"], wanted["name"][:120], record["scenario_id"], version_id, record["preset_id"], record["seed"], status, config, experiment_id=record["id"])
        add_audit_event(action="attack_experiment_retimed", outcome="success", reason="Attack start times moved to the early phase of the flight (in place).", request_id=f"retime-{folder.name}",
                        actor_id=actor[0], actor_name=actor[1], target_type="attack_experiment", target_id=record["id"],
                        metadata={"old_attacks": record["config"]["attacks"], "new_attacks": wanted["attacks"], "old_version": record["scenario_version_id"], "new_version": version_id})
        if status != record["status"]:
            add_audit_event(action="attack_experiment_rearmed", outcome="success", reason="Re-armed by the retiming update: back to ready.", request_id=f"retime-{folder.name}",
                            actor_id=actor[0], actor_name=actor[1], target_type="attack_experiment", target_id=record["id"], metadata={})
    print(f"Updated {len(changes)} experiments. Missions, plans, flights and history were not changed.")
    return 0


def after_start(attack: dict) -> str:
    return f"{attack['start_s']:g}-{attack['start_s'] + attack['duration_s']:g}"


if __name__ == "__main__":
    raise SystemExit(main())
