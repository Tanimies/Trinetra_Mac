"""The ONE list of mission types and objectives, with the words people read. Internal codes (area_survey, search_spiral, payload_dropoff ...) never change, so saved plans,
the API and the tests keep working; only these display labels and one-line descriptions do. The web pages read the same list from `frontend/src/missionCatalogue.ts`
(a test fails when the two disagree). Every description says that flights and drops are simulated.
"""
from __future__ import annotations

# Quick Mission types (key = Quick type id): label, one-line description
MISSION_KINDS: dict[str, dict[str, str]] = {
    "area_survey": {"label": "Valley area survey", "description": "A simulated survey flight in parallel tracks over a valley area."},
    "search_spiral": {"label": "Spiral search, avalanche or landslide zone", "description": "A simulated expanding-square search over an avalanche or landslide zone."},
    "relief_delivery": {"label": "Relief supply delivery, remote village", "description": "A simulated flight to a remote village; the supply drop is a logged software event only."},
    "perimeter_patrol": {"label": "Border perimeter patrol, LoC sector", "description": "A simulated patrol along the boundary of a sector of the Line of Control."},
    "waypoint_route": {"label": "Corridor waypoint route", "description": "A simulated flight through the points you choose along a corridor."},
    "waypoints_then_drop": {"label": "Waypoints then drop, supply corridor", "description": "A simulated corridor flight through waypoints, then a logged simulated supply drop."},
}

# Plan objectives (key = objective code): the title shown in the planner and Scenario Lab, one line
OBJECTIVES: dict[str, dict[str, str]] = {
    "area_survey": {"title": "Valley area survey", "description": "Simulated survey of a defined valley area."},
    "search_rescue": {"title": "Spiral search, avalanche or landslide zone", "description": "Simulated advisory search of an avalanche or landslide zone."},
    "perimeter_monitoring": {"title": "Border perimeter monitoring, LoC sector", "description": "Simulated patrol along a defined sector boundary."},
    "inspection": {"title": "Infrastructure inspection, selected points", "description": "Simulated inspection of operator-selected points."},
    "disaster_assessment": {"title": "Disaster assessment, flood or landslide area", "description": "Simulated survey of a response area."},
    "agricultural_survey": {"title": "Agricultural area survey", "description": "Simulated coverage of an agricultural area."},
    "mapping_survey": {"title": "Mapping and terrain survey", "description": "Simulated coverage of an area for mapping."},
    "target_tracking": {"title": "Observation route (no tracking)", "description": "Simulated waypoint route only; there is no tracking capability."},
    "environmental_monitoring": {"title": "Environmental monitoring, selected points", "description": "Simulated observation of operator-selected points."},
    "custom_mission": {"title": "Custom corridor mission", "description": "Simulated flight through operator-selected waypoints."},
    "relief_supply_delivery": {"title": "Relief supply delivery, remote village", "description": "Simulated delivery of relief supplies to a drop point (logged event only)."},
}
