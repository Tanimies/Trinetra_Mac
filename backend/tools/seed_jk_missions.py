"""Create the eight Jammu and Kashmir demonstration missions and their GPS attacks through the REAL API, as a GENERAL account, so every saved version, hash and audit entry is genuine.
Re-runnable after a reset: a mission whose title already exists is skipped (use --only to pick missions).

    set TRINETRA_SEED_USER=...  and  TRINETRA_SEED_PASSWORD=...   (never typed on the command line, never printed)
    python tools/seed_jk_missions.py --base http://127.0.0.1:8000 --origin http://127.0.0.1:5173 [--dry-run] [--only 1,3]

Everything is a SOFTWARE SIMULATION: flights run in PX4 SITL / Gazebo, drops are logged events, attacks change only the monitor's software copy of the GPS data. The six launch sites are open
valley or corridor ground near public place names (backend/app/mission_planning/sites.py); no military post or installation is used. The Gazebo ground is flat.

Per mission: P = primary (flies its own route), D = decoy (flies the SAME waypoints about 20 m to the side, same speed and altitude, linked to its primary by `decoy_of`),
S = standby (stays on the ground at the launch point, at least 3 m from every other aircraft, until it is needed). Cruise speed is the highest the route can safely fly, at most 60 m/s:
min(60, sqrt(acceleration x tightest corner radius)) from the planner's own rule (quick.safe_speed), so a route with wide corners flies at 60 and a tight one flies slower.
"""
from __future__ import annotations

import argparse
import http.cookiejar
import json
import math
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Optional

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.mission_planning.geometry import distance_m, from_enu, to_enu  # noqa: E402
from app.mission_planning.generators import PlanningLimits  # noqa: E402
from app.mission_planning.quick import safe_speed  # noqa: E402
from app.mission_planning.schemas import RouteWaypoint  # noqa: E402
from app.mission_planning.sites import JK_SITES  # noqa: E402

TARGET_SPEED_MPS = 60.0
CRUISE_ALTITUDE_M = 100.0
DROP_ALTITUDE_M = 20.0
DROP_HOVER_S = 20.0
DECOY_OFFSET_M = 20.0
MIN_SEPARATION_M = 3.0
TAKEOFF_S = 12.0                          # about the time to leave the ground (used by the closest-approach check)
# The attack clock (per aircraft): PX4 GPS time since its first armed sample with a 3D fix, which is what the monitor applies attack start times to.
# Measured in the simulator: take-off and the climb to the 100 m cruise altitude take 40-41 s, so an attack cannot honestly start at 20 s. Every attack starts as soon as
# the aircraft are on their route, the four experiments of a mission 5 s apart, all within 60 s.
ON_ROUTE_S = 42.0
START_SLOTS_S = (0.0, 5.0, 10.0, 15.0)
LATEST_START_S = 60.0
END_MARGIN_S = 10.0                       # an attack ends at least this long before the planned end of its aircraft's route


def km(x: float, y: float) -> tuple[float, float]:
    return (x * 1000.0, y * 1000.0)


# ---- the eight missions: ENU kilometres (east, north) from the launch site -------------------------------------------------------------------------------------------
# kind: drop (direct drop point) | waypoints_drop (points, drop at the last) | route (waypoints only) | patrol (path, one lap) | survey (lawnmower tracks) | spiral (expanding square)
def tracks(x0: float, x1: float, step: float, y0: float, y1: float) -> list[tuple[float, float]]:
    """Lawnmower tracks running north-south at x0, x0+step ... x1 (the two corners of every turn are separate points, so the corners are 90 degrees, not a hairpin)."""
    points: list[tuple[float, float]] = []
    x, up = x0, True
    while (x <= x1 + 1e-9) if x1 >= x0 else (x >= x1 - 1e-9):
        points += [km(x, y0), km(x, y1)] if up else [km(x, y1), km(x, y0)]
        up = not up
        x += step if x1 >= x0 else -step
    return points


MISSIONS: list[dict[str, Any]] = [
    {"n": 1, "title": "Uri valley relief supply delivery", "site": "uri", "kind": "drop", "primaries": 2, "decoys": 2, "standbys": 1, "objectives": ["relief_supply_delivery"],
     "routes": [[km(4.2, 5.0)], [km(-3.6, 5.8)]], "category": ["relief_supplies", "medical_kit"],
     "description": "Two simulated relief-supply drops to two remote villages in the Uri valley; each primary has a decoy beside it and a standby waits at the launch point."},
    {"n": 2, "title": "Poonch corridor waypoints then drop", "site": "poonch", "kind": "waypoints_drop", "primaries": 3, "decoys": 2, "standbys": 1, "objectives": ["relief_supply_delivery"],
     "routes": [[km(2, 3), km(4.5, 7), km(5.5, 11.5)], [km(0, 4), km(-0.5, 9), km(0.5, 14)], [km(-2, 3), km(-5, 6.5), km(-6.5, 11)]], "category": ["relief_supplies", "medical_kit", "relief_supplies"],
     "description": "Three simulated supply flights up three corridors from Poonch, each through waypoints and then a logged drop."},
    {"n": 3, "title": "Kupwara LoC sector perimeter patrol", "site": "kupwara", "kind": "patrol", "primaries": 2, "decoys": 2, "standbys": 1, "objectives": ["perimeter_monitoring"],
     "routes": [[km(1, 1), km(4, 1.5), km(5, 4.5), km(2, 5), km(0.5, 3)], [km(-1, 1), km(-4, 2), km(-5, 5), km(-2, 6), km(-0.5, 3.5)]],
     "description": "Two simulated patrols of neighbouring sectors of the Line of Control above the Kupwara valley (open terrain, one lap each)."},
    {"n": 4, "title": "Gurez valley area survey", "site": "gurez", "kind": "survey", "primaries": 2, "decoys": 2, "standbys": 2, "objectives": ["area_survey"],
     "routes": [tracks(1.0, 4.5, 0.5, 1.0, 4.0), tracks(-1.0, -4.5, 0.5, 1.0, 4.0)],
     "description": "Two simulated survey blocks (parallel north-south tracks 500 m apart) on either side of the Gurez valley."},
    {"n": 5, "title": "Rajouri avalanche-zone spiral search", "site": "rajouri", "kind": "spiral", "primaries": 2, "decoys": 2, "standbys": 1, "objectives": ["search_rescue"],
     "routes": [[km(3.0, 4.0)], [km(-3.0, 5.0)]],
     "description": "Two simulated expanding-square searches of two avalanche or landslide zones in the Rajouri foothills."},
    {"n": 6, "title": "Tangdhar corridor waypoint route", "site": "tangdhar", "kind": "route", "primaries": 3, "decoys": 2, "standbys": 1, "objectives": ["custom_mission"],
     "routes": [[km(2, 2), km(5, 4), km(8, 4.5), km(12, 7)], [km(0, 3), km(1, 7), km(3, 10), km(2, 14)], [km(-2, 2), km(-5, 3.5), km(-8, 3), km(-11, 6)]],
     "description": "Three simulated corridor flights along open ground near Tangdhar."},
    {"n": 7, "title": "Poonch dual relief drop", "site": "poonch", "kind": "drop", "primaries": 2, "decoys": 2, "standbys": 2, "objectives": ["relief_supply_delivery"],
     "routes": [[km(5.5, 6.5)], [km(-5.0, 7.5)]], "category": ["relief_supplies", "flotation_device"],
     "description": "Two simulated relief drops from Poonch, one each side of the corridor, with two standby aircraft at the launch point."},
    {"n": 8, "title": "Gurez waypoints then drop, three villages", "site": "gurez", "kind": "waypoints_drop", "primaries": 3, "decoys": 2, "standbys": 1, "objectives": ["relief_supply_delivery"],
     "routes": [[km(2, 2), km(4, 4.5), km(6, 5.5)], [km(0, 3.5), km(1, 7), km(0, 10)], [km(-2, 2), km(-4, 4), km(-6.5, 5)]], "category": ["relief_supplies", "medical_kit", "relief_supplies"],
     "description": "Three simulated supply flights from Gurez to three villages, through waypoints and then a logged drop at each."},
]


class Api:
    def __init__(self, base: str, origin: str) -> None:
        self.base, self.origin, self.csrf = base.rstrip("/"), origin, None
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(self, method: str, path: str, body: Any = None, timeout: int = 60) -> tuple[int, Any]:
        headers = {"Origin": self.origin, "Content-Type": "application/json"}
        if self.csrf and method != "GET":
            headers["X-CSRF-Token"] = self.csrf
        request = urllib.request.Request(self.base + path, data=json.dumps(body).encode() if body is not None else None, headers=headers, method=method)
        try:
            with self.opener.open(request, timeout=timeout) as response:
                return response.status, json.loads(response.read() or b"null")
        except urllib.error.HTTPError as error:
            text = error.read().decode(errors="replace")
            try:
                return error.code, json.loads(text)
            except ValueError:
                return error.code, {"raw": text[:300]}

    def login(self, user: str, password: str) -> None:
        status, body = self.call("POST", "/api/auth/login", {"username": user, "password": password})
        if status != 200:
            raise SystemExit(f"Login failed ({status}). Set TRINETRA_SEED_USER and TRINETRA_SEED_PASSWORD for a GENERAL account.")
        self.csrf = body["csrf_token"]
        if body.get("user", {}).get("role") not in (None, "GENERAL"):
            print("note: this is not a GENERAL account; saved versions may need approval.")


def shifted(origin: tuple[float, float], east_m: float, north_m: float) -> dict[str, float]:
    lat, lon = from_enu(origin, east_m, north_m)
    return {"latitude": round(lat, 7), "longitude": round(lon, 7)}


def bearing_unit(a: tuple[float, float], b: tuple[float, float]) -> tuple[float, float]:
    east, north, _ = to_enu(a, b[0], b[1])
    length = math.hypot(east, north) or 1.0
    return east / length, north / length


def build_plan(spec: dict[str, Any], speed: float, routes: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """The plan for one mission. `routes` (uav id -> generated route) is only used to derive each decoy's points from its primary's route."""
    site = JK_SITES[spec["site"]]
    origin = (site["latitude"], site["longitude"])
    primaries, decoys, standbys = spec["primaries"], spec["decoys"], spec["standbys"]
    ids = [f"px4-{i + 1}" for i in range(primaries + decoys + standbys)]
    aircraft: list[dict[str, Any]] = []
    starts: dict[str, tuple[float, float]] = {}
    for index in range(primaries):                                              # primaries side by side along the launch line, 8 m apart
        starts[ids[index]] = (0.0, 8.0 * index)
    first_leg = []
    for index in range(primaries):
        first = spec["routes"][index][0]
        first_leg.append(bearing_unit(origin, from_enu(origin, *first)))
    for k in range(decoys):                                                     # a decoy starts 20 m to the side of its primary (away from the other aircraft)
        primary = ids[k]
        ux, uy = first_leg[k]
        side = -1.0 if k % 2 == 0 else 1.0
        offset = (side * DECOY_OFFSET_M * -uy, side * DECOY_OFFSET_M * ux)
        starts[ids[primaries + k]] = (starts[primary][0] + offset[0], starts[primary][1] + offset[1])
    for k in range(standbys):                                                   # standbys wait at the launch point, 4 m apart, south of the primaries
        starts[ids[primaries + decoys + k]] = (4.0 * k, -12.0)
    sizes = {"drop": None}
    for index, uav in enumerate(ids):
        role = "primary" if index < primaries else "decoy" if index < primaries + decoys else "standby"
        item: dict[str, Any] = {"uav_id": uav, "callsign": f"{role[:3].upper()}-{uav[-1]}", "role": role, "priority": 1 if index == 0 else 2, "reassignable": True,
                                "start_location": shifted(origin, *starts[uav]), "altitude_m": CRUISE_ALTITUDE_M, "speed_mps": speed, "loiter_duration_s": 0.0,
                                "return_mode": "land_at_destination" if spec["kind"] in ("drop", "waypoints_drop", "route") else "return_to_start", "confirmed": True, "parameters": {}}
        if role == "standby":
            item.update(task_type="ground_standby", return_mode="land_at_destination")
        elif role == "primary":
            points = spec["routes"][index]
            geo = [shifted(origin, *p) for p in points]
            kind = spec["kind"]
            if kind == "drop":
                item.update(task_type="payload_dropoff", parameters={"drop_point": geo[0], "drop_altitude_m": DROP_ALTITUDE_M, "hover_duration_s": DROP_HOVER_S, "payload_category": spec["category"][index % len(spec["category"])]})
            elif kind == "waypoints_drop":
                item.update(task_type="payload_dropoff", parameters={"points": geo, "drop_index": len(geo) - 1, "drop_point": geo[-1], "drop_altitude_m": DROP_ALTITUDE_M, "hover_duration_s": DROP_HOVER_S,
                                                                     "payload_category": spec["category"][index % len(spec["category"])]})
            elif kind in ("route", "survey"):
                item.update(task_type="waypoint_route", parameters={"points": geo})
            elif kind == "patrol":
                item.update(task_type="perimeter_patrol", parameters={"path": geo, "laps": 1})
            elif kind == "spiral":
                item.update(task_type="expanding_square_search", parameters={"datum": geo[0], "track_spacing_m": 300.0, "search_radius_m": 1200.0, "heading_deg": 0.0})
        else:
            k = index - primaries
            primary = ids[k]
            item.update(task_type="waypoint_route", decoy_of=primary)       # same return mode as its primary (set above)
            if routes and primary in routes:
                path = [w for w in routes[primary]["waypoints"] if w["action"] not in ("takeoff", "land")]
                ux, uy = first_leg[k]
                side = -1.0 if k % 2 == 0 else 1.0
                offset = (side * DECOY_OFFSET_M * -uy, side * DECOY_OFFSET_M * ux)
                if len(path) > 48:
                    keep = [path[int(i * (len(path) - 1) / 47)] for i in range(48)]
                    path = keep
                item["parameters"] = {"points": [shifted((w["latitude"], w["longitude"]), *offset) for w in path]}
            else:
                item["parameters"] = {"points": [shifted(origin, *(starts[uav][0] + 100.0, starts[uav][1] + 100.0))]}
        aircraft.append(item)
    farthest = max(distance_m(origin, (a["start_location"]["latitude"], a["start_location"]["longitude"])) for a in aircraft)
    for a in aircraft:
        params = a["parameters"]
        for p in list(params.get("points") or []) + list(params.get("path") or []) + [q for q in (params.get("drop_point"), params.get("datum")) if q]:
            farthest = max(farthest, distance_m(origin, (p["latitude"], p["longitude"])))
    area = {"kind": "circle", "centre": {"latitude": site["latitude"], "longitude": site["longitude"]}, "radius_m": round(farthest + 1500.0, 0), "vertices": []}
    del sizes
    return {"objectives": list(spec["objectives"]), "description": spec["description"][:500], "operating_area": area, "required_uav_count": len(ids), "max_duration_minutes": None,
            "constraints": {"max_distance_from_start_m": None, "max_altitude_m": None}, "auto_limits": {"max_distance_from_start_m": True, "max_altitude_m": True, "max_duration_minutes": True},
            "notes": f"{site['name']}: {site['place']}. Simulated; the Gazebo ground is flat.", "allow_multiple_primary": primaries > 1, "launch_altitude_m": site["altitude_m"],
            "selected_uav_ids": ids, "activated_uav_ids": ids, "aircraft": aircraft, "workflow_stage": "review", "current_uav_index": 0}


def preview_all(api: Api, plan: dict[str, Any], routes_for: Optional[list[str]] = None) -> dict[str, Any]:
    routes: dict[str, Any] = {}
    for item in plan["aircraft"]:
        if routes_for is not None and item["uav_id"] not in routes_for:
            continue
        status, preview = api.call("POST", "/api/mission-plans/preview-route", {"plan": plan, "uav_id": item["uav_id"]})
        if status != 200:
            raise SystemExit(f"{item['uav_id']}: the planner refused the route ({status}): {json.dumps(preview)[:600]}")
        item["route"] = preview["route"]
        routes[item["uav_id"]] = preview["route"]
        if preview.get("limits"):
            plan["constraints"]["max_distance_from_start_m"] = max(plan["constraints"].get("max_distance_from_start_m") or 0.0, preview["limits"]["max_distance_from_start_m"])
            plan["constraints"]["max_altitude_m"] = preview["limits"]["max_altitude_m"]
    return routes


def min_pair_distance_m(plan: dict[str, Any]) -> tuple[float, str]:
    """The smallest distance between any two flying aircraft at the same instant (all fly the same speed), sampled every second."""
    paths: dict[str, list[tuple[float, float, float]]] = {}
    for item in plan["aircraft"]:
        route = item.get("route")
        if not route or item["role"] == "standby":
            continue
        points = [(w["latitude"], w["longitude"], w.get("hover_s", 0.0)) for w in route["waypoints"]]
        paths[item["uav_id"]] = points
    origin = next(iter(paths.values()))[0][:2]

    def position(points: list[tuple[float, float, float]], speed: float, t: float) -> Optional[tuple[float, float]]:
        t = max(0.0, t - TAKEOFF_S)
        for (la, lo, hover), (lb, lob, _h) in zip(points, points[1:]):
            leg = distance_m((la, lo), (lb, lob))
            span = leg / speed
            if t <= span:
                f = t / span if span else 1.0
                ea, na, _ = to_enu(origin, la, lo)
                eb, nb, _ = to_enu(origin, lb, lob)
                return ea + (eb - ea) * f, na + (nb - na) * f
            t -= span + hover
        return None

    speed = plan["aircraft"][0]["speed_mps"]
    worst, who = 1e9, ""
    longest = max(sum(distance_m(p[:2], q[:2]) for p, q in zip(pts, pts[1:])) / speed for pts in paths.values()) + 120
    ids = list(paths)
    for second in range(int(TAKEOFF_S), int(longest)):
        placed = {uav: position(paths[uav], speed, float(second)) for uav in ids}
        for i, a in enumerate(ids):
            for b in ids[i + 1:]:
                if placed[a] and placed[b]:
                    d = math.hypot(placed[a][0] - placed[b][0], placed[a][1] - placed[b][1])
                    if d < worst:
                        worst, who = d, f"{a}/{b} at {second} s"
    return worst, who


# ---- attacks: realistic, tied to a phase of the flight, 3 or 4 per mission -------------------------------------------------------------------------------------------
def phase_time_s(route: dict[str, Any], speed: float, fraction: float) -> float:
    """Flight time (seconds after arming) at which an aircraft has flown `fraction` of its route length."""
    points = [(w["latitude"], w["longitude"], w.get("hover_s", 0.0)) for w in route["waypoints"]]
    legs = [distance_m(a[:2], b[:2]) for a, b in zip(points, points[1:])]
    target = sum(legs) * fraction
    flown, t = 0.0, TAKEOFF_S
    for leg, (_la, _lo, hover) in zip(legs, points):
        if flown + leg >= target:
            return round(t + (target - flown) / speed, 1)
        flown += leg
        t += leg / speed + hover
    return round(t, 1)


def drop_time_s(route: dict[str, Any], speed: float) -> Optional[float]:
    points = route["waypoints"]
    t = TAKEOFF_S
    for a, b in zip(points, points[1:]):
        t += distance_m((a["latitude"], a["longitude"]), (b["latitude"], b["longitude"])) / speed + a.get("hover_s", 0.0)
        if b["action"] == "payload_release_point":
            return round(t, 1)
    return None


def route_end_s(route: dict[str, Any]) -> float:
    """The planned end of an aircraft's route on the attack clock: the climb, then the route at its speed."""
    return ON_ROUTE_S + float(route["duration_s"])


def attack_sets(spec: dict[str, Any], plan: dict[str, Any]) -> list[dict[str, Any]]:
    """The four attack experiments of one mission, in order: slow drift, jump, offset on a primary and its decoy, and the mission's fourth. All start early on the route."""
    by_id = {item["uav_id"]: item for item in plan["aircraft"]}
    primaries = [item["uav_id"] for item in plan["aircraft"] if item["role"] == "primary"]
    decoys = {item["decoy_of"]: item["uav_id"] for item in plan["aircraft"] if item["role"] == "decoy" and item.get("decoy_of")}
    standbys = [item["uav_id"] for item in plan["aircraft"] if item["role"] == "standby"]
    p1, p2 = primaries[0], primaries[1]
    first, second, third, fourth = (ON_ROUTE_S + slot for slot in START_SLOTS_S)

    def one(target: str, kind: str, start: float, duration: float, magnitude: float, direction: Optional[float] = None) -> dict[str, Any]:
        attack = {"target_aircraft": target, "type": kind, "start_s": round(start, 1), "duration_s": duration, "magnitude": magnitude}
        if direction is not None:
            attack["direction_deg"] = direction
        end = route_end_s(by_id[target]["route"] if by_id[target].get("route") else by_id[p1]["route"]) - END_MARGIN_S
        attack["duration_s"] = round(max(5.0, min(duration, end - attack["start_s"])), 1)
        return attack

    both = [one(p1, "offset", third, 70.0, 60.0, 30.0)] + ([one(decoys[p1], "offset", third, 70.0, 60.0, 30.0)] if p1 in decoys else [])
    sets = [
        {"name": f"{spec['title']}: slow drift capture of {p1}, just after joining the route", "phase": "just after joining the route", "attacks": [one(p1, "drift", first, 90.0, 0.6, 60.0)]},
        {"name": f"{spec['title']}: sudden position jump of {p2} on the first leg", "phase": "first leg of the route", "attacks": [one(p2, "jump", second, 25.0, 150.0, 120.0)]},
        {"name": f"{spec['title']}: constant offset on {p1} and its decoy on the first leg", "phase": "first leg of the route", "attacks": both},
    ]
    kind4 = {1: 1, 2: 0, 0: 2}[spec["n"] % 3]          # by mission number, so all three fourth attacks really occur (missions 1, 4, 7 / 2, 5, 8 / 3, 6)
    if kind4 == 0:
        sets.append({"name": f"{spec['title']}: velocity-consistent drift of {p2} on the first leg", "phase": "first leg of the route", "attacks": [one(p2, "consistent_drift", fourth, 100.0, 0.8, 200.0)]})
    elif kind4 == 1:
        sets.append({"name": f"{spec['title']}: intermittent GPS loss on {p1} on the first leg", "phase": "first leg of the route", "attacks": [one(p1, "intermittent_loss", fourth, 90.0, 6.0)]})
    else:
        target = decoys.get(p2) or (standbys[0] if standbys else p2)
        note = "the decoy beside the second primary" if decoys.get(p2) else "a standby (it matters only once that aircraft flies)"
        sets.append({"name": f"{spec['title']}: gradual drift on {note}, first leg", "phase": "first leg of the route", "attacks": [one(target, "drift", fourth, 80.0, 0.5, 300.0)]})
    return sets


def main(argv: Optional[list[str]] = None, api: Optional[Api] = None) -> int:
    """`api`: an already signed-in client (so a caller that verifies afterwards uses one session and the audit log gets one login, not two)."""
    parser = argparse.ArgumentParser(description="Create the Jammu and Kashmir demonstration missions and attacks through the API (simulation only).")
    parser.add_argument("--base", default="http://127.0.0.1:8000")
    parser.add_argument("--origin", default="http://127.0.0.1:5173", help="an allowed origin (the web page's address)")
    parser.add_argument("--only", default="", help="comma-separated mission numbers, e.g. 1,3")
    parser.add_argument("--dry-run", action="store_true", help="plan every route through the API and print the summary, but save nothing")
    parser.add_argument("--speed", type=float, default=TARGET_SPEED_MPS, help="the highest cruise speed to use (m/s); a route with tight corners flies slower")
    args = parser.parse_args(argv)
    if api is None:
        user, password = os.environ.get("TRINETRA_SEED_USER", ""), os.environ.get("TRINETRA_SEED_PASSWORD", "")
        if not user or not password:
            raise SystemExit("Set TRINETRA_SEED_USER and TRINETRA_SEED_PASSWORD (a GENERAL account).")
        api = Api(args.base, args.origin)
        api.login(user, password)
    limits = PlanningLimits.from_config()
    status, existing = api.call("GET", "/api/scenarios")
    titles = {item.get("title") for item in (existing if isinstance(existing, list) else (existing or {}).get("scenarios", []))}
    chosen = {int(x) for x in args.only.split(",") if x.strip()}
    summary = []
    for spec in MISSIONS:
        if chosen and spec["n"] not in chosen:
            continue
        if spec["title"] in titles and not args.dry_run:
            print(f"{spec['n']}. {spec['title']}: already saved, skipped")
            continue
        # 1. the geometry at a slow speed, to learn the safe cruise speed of the primaries
        plan = build_plan(spec, 10.0)
        primary_ids = [a["uav_id"] for a in plan["aircraft"] if a["role"] == "primary"]
        routes = preview_all(api, plan, primary_ids)
        safe = min(safe_speed([RouteWaypoint.model_validate(w) for w in routes[p]["waypoints"]], limits)["speed_mps"] for p in primary_ids)
        speed = float(max(8.0, math.floor(min(args.speed, safe))))
        # 2. the final plan at that speed, decoys derived from the primaries' routes
        plan = build_plan(spec, speed)
        routes = preview_all(api, plan, primary_ids)
        plan = build_plan(spec, speed, routes)
        preview_all(api, plan)
        closest, where = min_pair_distance_m(plan)
        if closest < MIN_SEPARATION_M:
            raise SystemExit(f"{spec['title']}: two aircraft would come within {closest:.1f} m ({where}); the routes need changing.")
        sets = attack_sets(spec, plan)
        durations = {a["uav_id"]: round(a["route"]["duration_s"] / 60.0, 1) for a in plan["aircraft"] if a["role"] != "standby"}
        roles = "".join(sorted(a["role"][0].upper() for a in plan["aircraft"]))
        row = {"n": spec["n"], "title": spec["title"], "aircraft": len(plan["aircraft"]), "roles": roles, "speed_mps": speed, "safe_speed_mps": round(safe, 1), "minutes": max(durations.values()),
               "closest_m": round(closest, 1), "attacks": len(sets)}
        summary.append(row)
        print(json.dumps(row))
        if args.dry_run:
            continue
        config = {"uav_count": 4, "task_count": 10, "seed": 21, "duration": 180, "spoofing_type": "none", "target_uav": "UAV-02", "spoof_start": 15, "spoof_duration": 35,
                  "spoof_magnitude": 3, "response_policy": "adaptive", "detector_threshold": None}
        code, saved = api.call("POST", "/api/scenarios", {"title": spec["title"], "config": config, "intent": {"schema_version": 2, "mission_plan": plan, "uav_fault_assignments": []}})
        if code != 201:
            raise SystemExit(f"{spec['title']}: could not be saved ({code}): {json.dumps(saved)[:700]}")
        scenario_id, version_id = saved["id"], saved["versions"][0]["id"]
        for number, item in enumerate(sets, start=1):
            code, made = api.call("POST", "/api/attack-lab/experiments", {"name": item["name"][:120], "scenario_id": scenario_id, "scenario_version_id": version_id, "seed": 100 * spec["n"] + number,
                                                                          "config": {"attacks": item["attacks"]}, "status": "ready"})
            if code != 201:
                raise SystemExit(f"{item['name']}: attack could not be saved ({code}): {json.dumps(made)[:700]}")
            print(f"     attack {number}: {item['name']} | {item['phase']} | " + "; ".join(f"{a['target_aircraft']} {a['type']} {a['magnitude']} from {a['start_s']} s for {a['duration_s']} s" for a in item["attacks"]))
    print(json.dumps(summary))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
