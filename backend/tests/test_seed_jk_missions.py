"""The eight demonstration missions, checked without a backend: real route generation, the fleet rules, and that every attack type the catalogue promises is really used."""
from __future__ import annotations

import collections
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import seed_jk_missions as seed  # noqa: E402

from app.mission_planning.generators import PlanningLimits, generate_route  # noqa: E402
from app.mission_planning.schemas import MissionPlan  # noqa: E402


def built(spec):
    plan = seed.build_plan(spec, 40.0)

    def routes_for(role):
        model = MissionPlan.model_validate(plan)
        for item, data in zip(model.aircraft, plan["aircraft"]):
            if item.role == role:
                data["route"] = generate_route(item, model, PlanningLimits.from_config()).model_dump(mode="json")
    routes_for("primary")
    routes = {a["uav_id"]: a["route"] for a in plan["aircraft"] if a.get("route")}
    plan = seed.build_plan(spec, 40.0, routes)
    routes_for("primary")
    routes_for("decoy")
    return plan


def test_eight_missions_of_five_or_six_aircraft_with_linked_decoys_and_no_bengaluru():
    assert len(seed.MISSIONS) == 8 and len({m["title"] for m in seed.MISSIONS}) == 8
    for spec in seed.MISSIONS:
        plan = seed.build_plan(spec, 40.0)
        MissionPlan.model_validate(plan)
        roles = collections.Counter(a["role"] for a in plan["aircraft"])
        assert len(plan["aircraft"]) in (5, 6) and roles["primary"] in (2, 3) and roles["decoy"] == 2 and roles["standby"] in (1, 2)
        assert all(33.0 < a["start_location"]["latitude"] < 35.0 for a in plan["aircraft"])
        assert plan["launch_altitude_m"] > 800


def test_every_attack_type_the_missions_promise_is_really_used():
    types: collections.Counter = collections.Counter()
    per_mission = []
    for spec in seed.MISSIONS:
        sets = seed.attack_sets(spec, built(spec))
        per_mission.append(len(sets))
        for item in sets:
            for attack in item["attacks"]:
                types[attack["type"]] += 1
    assert per_mission == [4] * 8
    assert set(types) == {"drift", "jump", "offset", "consistent_drift", "intermittent_loss"}
    assert types["intermittent_loss"] == 3 and types["consistent_drift"] == 3


def test_every_seeded_attack_starts_within_a_minute_on_route_and_ends_before_its_mission_does():
    for spec in seed.MISSIONS:
        plan = built(spec)
        routes = {a["uav_id"]: a["route"] for a in plan["aircraft"] if a.get("route")}
        starts = []
        for item in seed.attack_sets(spec, plan):
            assert "approach" not in item["name"] and "corridor" not in item["name"].split(":", 1)[1] and "valley" not in item["name"].split(":", 1)[1]
            for attack in item["attacks"]:
                assert seed.ON_ROUTE_S <= attack["start_s"] <= 60.0, (item["name"], attack)
                assert attack["start_s"] + attack["duration_s"] <= seed.route_end_s(routes[attack["target_aircraft"]]) - 1.0, (item["name"], attack)
                assert attack["duration_s"] >= 20.0, (item["name"], attack)            # still long enough to be seen
            starts.append(item["attacks"][0]["start_s"])
        assert len(set(starts)) == 4 and starts == sorted(starts)
