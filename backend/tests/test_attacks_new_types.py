"""The two attack types added for the Jammu and Kashmir missions: velocity-consistent drift and intermittent GPS loss (software-only, deterministic)."""
from __future__ import annotations

import numpy as np

from app.research.attacks import ATTACK_SPECS, ATTACK_TYPES, STATELESS_TYPES, AttackConfig, GpsStream, attack_limits, inject


def stream(n=120):
    t = np.arange(n, dtype=float)
    position = np.stack([t * 10.0, np.zeros(n), np.full(n, 50.0)], axis=1)
    velocity = np.tile(np.array([10.0, 0.0, 0.0]), (n, 1))
    return GpsStream(t, position, velocity)


def test_both_types_are_in_the_one_catalogue_with_a_plain_description():
    assert {"consistent_drift", "intermittent_loss"} <= set(ATTACK_TYPES) and {"consistent_drift", "intermittent_loss"} <= set(STATELESS_TYPES)
    served = {item["type"]: item for item in attack_limits()["types"]}
    assert "hard to notice" in served["consistent_drift"]["summary"] and served["intermittent_loss"]["uses_direction"] is False
    assert ATTACK_SPECS["intermittent_loss"].magnitude.unit == "s"


def test_a_consistent_drift_moves_the_position_and_the_velocity_together():
    attack = AttackConfig(target_aircraft="px4-1", type="consistent_drift", start_s=20, duration_s=40, magnitude=2.0, direction_deg=90)
    out = inject(stream(), [attack], seed=1).stream
    base = stream()
    east_error = out.position[:, 0] - base.position[:, 0]
    assert east_error[19] == 0 and abs(east_error[40] - 2.0 * 20) < 1e-9 and abs(east_error[59] - 2.0 * 39) < 1e-9 and east_error[60] == 0
    assert np.allclose(out.velocity[30:60, 0] - base.velocity[30:60, 0], 2.0) and np.allclose(out.velocity[:20], base.velocity[:20])


def test_an_intermittent_loss_freezes_the_position_in_repeating_gaps_and_is_deterministic():
    attack = AttackConfig(target_aircraft="px4-1", type="intermittent_loss", start_s=10, duration_s=60, magnitude=5.0)     # gap 5 s, back for 10 s
    out = inject(stream(), [attack], seed=3).stream
    base = stream()
    assert np.allclose(out.position[:10], base.position[:10])
    assert np.allclose(out.position[10:15, 0], base.position[10, 0]) and np.allclose(out.velocity[10:15], 0.0)         # the first gap
    assert np.allclose(out.position[15:25], base.position[15:25])                                                         # the fix is back for 10 s
    assert np.allclose(out.position[25:30, 0], base.position[25, 0])                                                      # the next gap
    assert np.allclose(out.position[70:], base.position[70:])
    assert np.array_equal(out.position, inject(stream(), [attack], seed=3).stream.position)
