"""The shared mission catalogue: the words people read come from ONE list, the backend and the web pages agree, and everything says "simulated"."""
from __future__ import annotations

import re
from pathlib import Path

from app.mission_planning import quick
from app.mission_planning.catalogue import MISSION_KINDS, OBJECTIVES

TS = (Path(__file__).resolve().parents[2] / "frontend" / "src" / "missionCatalogue.ts").read_text(encoding="utf-8")


def _ts(block: str, field_a: str, field_b: str) -> dict[str, tuple[str, str]]:
    body = TS[TS.index(f"export const {block}"):]
    body = body[:body.index("\n}\n")]
    return {m.group(1): (m.group(2), m.group(3)) for m in re.finditer(rf"^\s+(\w+): \{{ {field_a}: '([^']*)', {field_b}: '([^']*)' \}},$", body, re.M)}


def test_backend_and_web_pages_use_the_same_words():
    assert _ts("MISSION_KINDS", "label", "description") == {k: (v["label"], v["description"]) for k, v in MISSION_KINDS.items()}
    assert _ts("OBJECTIVES", "title", "description") == {k: (v["title"], v["description"]) for k, v in OBJECTIVES.items()}


def test_every_quick_type_takes_its_label_from_the_catalogue_and_every_description_says_simulated():
    assert {key: spec["label"] for key, spec in quick.QUICK_TYPES.items()} == {key: value["label"] for key, value in MISSION_KINDS.items()}
    for item in list(MISSION_KINDS.values()) + [{"description": v["description"]} for v in OBJECTIVES.values()]:
        assert "simulated" in item["description"].lower()
    assert "waypoints_then_drop" in quick.QUICK_TYPES and "tracking" not in OBJECTIVES["target_tracking"]["title"].lower().replace("no tracking", "")


def test_codes_are_unchanged():
    assert set(MISSION_KINDS) == {"area_survey", "search_spiral", "relief_delivery", "perimeter_patrol", "waypoint_route", "waypoints_then_drop"}
