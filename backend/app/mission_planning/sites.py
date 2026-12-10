"""Six generic SIMULATED launch sites on the Indian side of the Line of Control, in open valley or corridor terrain, for the Jammu and Kashmir demonstration missions.

Public place names and approximate coordinates only (good to a few hundred metres at best): NO military post, installation or camp is used or implied, and nothing here is a
claim about the real ground. The Gazebo world is FLAT: the coordinates, the launch altitude above sea level (which sets the simulator's home altitude) and the map are real
places, the mountains are not simulated. Everything flown from these sites is a software simulation.
"""
from __future__ import annotations

from typing import Any

JK_SITES: dict[str, dict[str, Any]] = {
    "uri": {"name": "Uri valley", "place": "open farmland in the Jhelum valley near Uri, Baramulla district", "latitude": 34.0870, "longitude": 74.0300, "altitude_m": 1380.0},
    "kupwara": {"name": "Kupwara valley", "place": "open fields in the Kupwara valley, Kupwara district", "latitude": 34.5180, "longitude": 74.2650, "altitude_m": 1600.0},
    "gurez": {"name": "Gurez valley", "place": "open meadow in the Gurez valley (Dawar), Bandipora district", "latitude": 34.6330, "longitude": 74.8400, "altitude_m": 2390.0},
    "tangdhar": {"name": "Tangdhar corridor", "place": "open ground in the Karnah valley near Tangdhar, Kupwara district", "latitude": 34.3880, "longitude": 73.9010, "altitude_m": 1560.0},
    "poonch": {"name": "Poonch corridor", "place": "open fields near Poonch town, Poonch district", "latitude": 33.7640, "longitude": 74.0800, "altitude_m": 970.0},
    "rajouri": {"name": "Rajouri foothills", "place": "open ground near Rajouri town, Rajouri district", "latitude": 33.3680, "longitude": 74.3150, "altitude_m": 905.0},
}
