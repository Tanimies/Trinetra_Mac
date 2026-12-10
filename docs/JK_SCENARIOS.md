# Jammu and Kashmir demonstration scenarios (Run 23)

Everything here is a **software simulation**: flights run in PX4 SITL and Gazebo, drops are logged events, and attacks change only the monitor's software copy of the GPS data.
Status words: implemented, tested, verified live, not verified.

## Sites (`backend/app/mission_planning/sites.py`) - implemented
Six generic launch sites on the Indian side of the Line of Control, in open valley or corridor ground, named only by public place: Uri valley, Kupwara valley, Gurez valley,
Tangdhar corridor, Poonch corridor, Rajouri foothills. Coordinates and launch altitude are approximate (good to a few hundred metres at best). **No military post, installation or
camp is used or implied.** The plan field `launch_altitude_m` (metres above sea level) now sets the simulator's home altitude, so PX4's altitude AMSL and the map's elevation
figures are those of the place, and "Restart at mission start" puts the simulation at the site (the "different location" warning goes away).
**Honest limit: the Gazebo ground is flat.** Coordinates, altitude and the map are real places; the mountains are not simulated.

## Fleet model - implemented, tested
`AircraftPlan.decoy_of` (optional, omitted when empty) links a decoy to ONE primary; `allow_multiple_primary` was already there. A decoy flies the same waypoints as its primary,
20 m to the side, same speed and altitude. A standby is a `ground_standby` aircraft at the launch point (at least 3 m from every other aircraft). A ready standby can be given a
route at run time even when it is not in the deployed plan; the approved plan version is never changed (the route is recorded in the run record, the story and the audit log).
A standby that already covers one primary is unavailable for another, with the reason "it is already covering pxN's route".

## The eight missions (`backend/tools/seed_jk_missions.py`) - implemented; rehearsed on scratch databases
| # | Mission | Site | Aircraft | Cruise speed | Flight time |
|---|---|---|---|---|---|
| 1 | Uri valley relief supply delivery (2 drops) | Uri | 5: 2P + 2D + 1S | 60 m/s | 2.3 min |
| 2 | Poonch corridor waypoints then drop (3 drops) | Poonch | 6: 3P + 2D + 1S | 60 m/s | 4.3 min |
| 3 | Kupwara LoC sector perimeter patrol | Kupwara | 5: 2P + 2D + 1S | 60 m/s | 4.9 min |
| 4 | Gurez valley area survey | Gurez | 6: 2P + 2D + 2S | 49 m/s | 11.5 min |
| 5 | Rajouri avalanche-zone spiral search | Rajouri | 5: 2P + 2D + 1S | 38 m/s | 7.8 min |
| 6 | Tangdhar corridor waypoint route | Tangdhar | 6: 3P + 2D + 1S | 60 m/s | 4.2 min |
| 7 | Poonch dual relief drop | Poonch | 6: 2P + 2D + 2S | 60 m/s | 2.9 min |
| 8 | Gurez waypoints then drop, three villages | Gurez | 6: 3P + 2D + 1S | 60 m/s | 3.2 min |

Speed: the unit of the platform limit (`TRINETRA_MP_MAX_SPEED_MPS`, default 90, the owner's "89") is **metres per second**. The seed uses min(60, the planner's own safe corner speed
sqrt(10 m/s2 x tightest corner radius)). Wide corners allow 60; the survey's 90-degree track turns allow 49; the spiral's first legs allow 38. Corridor and drop routes are one-way
(they land at the destination) because a turn-around at the end would limit the speed to about 15 m/s. The survey is a hand-laid lawnmower of waypoints (a `coverage_survey` task would
send both primaries over the same area). The detector was trained at about 10 m/s: at 60 m/s it showed four Watch episodes (probability 56 %, no Suspected or Confirmed) on one
clean 5-minute patrol of 4 aircraft.

## Attacks - implemented, tested
Eight types (`backend/app/research/attacks.py`): offset, jump, drift, freeze, noise, velocity inconsistency, **velocity-consistent drift** and **intermittent GPS loss**. The detector's
training data still uses only the original six (`TRAINING_TYPES`), so the model and dataset are unchanged. Injection changes only the monitor's software copy of the GPS data.

**Timing.** The attack clock is per aircraft: PX4 GPS time since its first armed sample with a 3D fix. Take-off and the climb to 100 m take 40-42 s on it, so no attack can honestly
start earlier. The four experiments of a mission start at 42, 47, 52 and 57 s ("just after joining the route", "first leg"). The end-of-route check uses the same clock (climb at
0.42 s per metre plus route flying time).

**Implement.** Pressed before a flight, the attack starts automatically when the mission starts. Pressed during one, it is armed into that flight and a start time that has already
passed moves to 3 s from now. Re-arm puts an implemented or completed experiment back to ready.

**What is visible.** While an attack is on, the map draws a hollow red "Reported GPS" marker with a line to the true position, and a notice names the aircraft, type and time left.

**Existing databases:** `python backend/tools/retime_attacks.py` (dry run), then `--apply --by <user>` with the website stopped, moves stored seeded attacks to the early starts after a
verified backup. Missions and flight history are not touched.

**Measured (2026-12-10, scratch copy, Kupwara and Uri).** All eight runs started at 43-58.5 s and completed. Jump, offset and intermittent loss were detected within about 4 s.
Slow drifts on a primary reached Watch about 28 s after starting; the Kupwara decoy drift was detected during the drift in one run and only when it ended (snap back) in the repeat, and one run
showed an early Watch on an aircraft that was not attacked.

## Reset and seed
`python backend/tools/reset_data.py --dry-run`, then `--confirm --by <user>` (stop the website first; it refuses while a backend answers on 8000 or 8003). Backups go to
`D:\TRINETRA_backups\reset-YYYYMMDD-HHMM`. Then `TRINETRA_SEED_USER`/`TRINETRA_SEED_PASSWORD` (a GENERAL account) and `python backend/tools/seed_jk_missions.py`.
**The real database was reset on 2026-12-07** (backup `D:\TRINETRA_backupseset-20261207-2303`). Seeding it needs the GENERAL account's password; until that is done it holds no missions.
