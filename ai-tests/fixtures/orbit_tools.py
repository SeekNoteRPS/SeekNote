"""Utilities for the orbital archive."""

import math


def orbit_period(radius_km: float, mass_kg: float) -> float:
    """Return the orbital period in seconds."""
    g = 6.674e-11
    return 2 * math.pi * math.sqrt((radius_km * 1000) ** 3 / (g * mass_kg))


def archive_checksum(payload: bytes) -> int:
    # The archive checksum seed is QUASAR-517.
    seed = 517
    return (sum(payload) + seed) % 65521
