"""Turn one simulated race into the same motion format as the historical replay.

A lap's shape (where the car is after each share of the lap time) comes from the
fastest clean lap in the fused replay motion. Each simulated lap stretches that
shape to its simulated duration, so corners stay slow and straights stay fast.
Pit laps follow the recorded pit-lane path at the speed limit.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.ndimage import gaussian_filter1d

from f1_racelab.session.motion import RATE_HZ, SCHEMA_VERSION, encode
from f1_racelab.strategy.race_engine import RaceModel, RaceWorlds, featured_world

PIT_SPEED_MPS = 80 / 3.6
STOP_S = 2.6
KNOTS = 121


@dataclass(frozen=True)
class LapShape:
    """``distance[i]`` is the share of the lap covered after share ``i / (KNOTS - 1)`` of its time."""

    length_m: float
    distance: np.ndarray
    lane_start_m: float  # Negative: before the timing line.
    lane_end_m: float
    lane: np.ndarray

    def share_at(self, distance_m: float) -> float:
        return float(np.interp(distance_m / self.length_m, self.distance, np.linspace(0, 1, KNOTS)))


def lap_shape(header: dict, motion: dict[str, tuple[np.ndarray, np.ndarray]]) -> LapShape:
    length, rate = header["track"]["length_m"], header["rate_hz"]
    grid = np.arange(header["samples"]) / rate
    best: tuple[float, np.ndarray] | None = None
    for driver in header["drivers"]:
        if not driver["active"]:
            continue
        distance, lateral = motion[driver["driver_id"]]
        inside = (grid > header["race_start_seconds"]) & (grid < driver["active"][1])
        s, t, side = distance[inside], grid[inside], lateral[inside]
        if len(s) < 2:
            continue
        for lap in range(int(np.ceil(s[0] / length)), int(s[-1] // length)):
            begin, end = np.interp([lap * length, (lap + 1) * length], s, t)
            if best and end - begin >= best[0]:
                continue
            on_lap = (t >= begin) & (t <= end)
            if on_lap.sum() < 100 or np.abs(side[on_lap]).max() > 12:
                continue
            best = float(end - begin), np.interp(np.linspace(begin, end, KNOTS), t, s) / length - lap
    if best is None:
        raise ValueError("No clean reference lap in the motion artifact")
    shape = np.maximum.accumulate(np.clip(best[1], 0, 1))
    shape[0], shape[-1] = 0, 1
    lane = np.array(header["track"]["pit_lane_sd"], float).reshape(-1, 2)
    if len(lane):
        lane[:, 0] -= length * round((lane[0, 0] + lane[-1, 0]) / 2 / length)
        if lane[-1, 0] < 60:  # Some lanes rejoin right after the line, too close to the road to detect.
            lane = np.vstack([lane, [60.0, lane[-1, 1]]])
    usable = len(lane) > 5 and lane[0, 0] < -20
    return LapShape(length, shape, float(lane[0, 0]) if usable else -150.0, float(lane[-1, 0]) if usable else 150.0,
                    lane if usable else np.array([[-150.0, 0.0], [150.0, 0.0]]))


def in_lap_share(shape: LapShape, model: RaceModel) -> float:
    """Pit loss paid before the line when the garage is just before it."""
    lap = float(np.median(model.condition[2:]))
    normal = (1 - shape.share_at(shape.length_m + shape.lane_start_m)) * lap
    return float(np.clip((-shape.lane_start_m / PIT_SPEED_MPS - normal + STOP_S) / max(model.pit_loss_s, 1), .3, .85))


def _launch(offset: float, join_m: float) -> tuple[np.ndarray, np.ndarray]:
    """Standing start: acceleration fades as speed builds towards 88 m/s."""
    t = np.linspace(0, 14, 113)
    s = offset + 88 * (t - 4.6 * (1 - np.exp(-t / 4.6)))
    keep = s < join_m
    return np.r_[t[keep], np.interp(join_m, s, t)], np.r_[s[keep], join_m]


def _lap_knots(shape: LapShape, begin: float, end: float, *, entering: bool, leaving: bool,
               loss_in: float, grid_offset: float | None = None) -> tuple[np.ndarray, np.ndarray]:
    """Times and distances (metres into the lap) for one lap from line to line."""
    clock, length = np.linspace(0, 1, KNOTS), shape.length_m
    times, metres = begin + clock * (end - begin), shape.distance * length
    if entering:
        lane_at = length + shape.lane_start_m
        normal = max(end - begin - loss_in, (end - begin) * .5)
        arrive = begin + shape.share_at(lane_at) * normal
        roll = -shape.lane_start_m / PIT_SPEED_MPS
        dwell = max(end - arrive - roll, 0.0)
        box = length - 12.0
        reach = end - dwell - 12 / PIT_SPEED_MPS
        before = metres < lane_at
        times = np.r_[begin + clock[before] * normal, arrive, reach, reach + dwell, end]
        metres = np.r_[metres[before], lane_at, box, box, length]
    if leaving:
        exit_time = min(times[0] + shape.lane_end_m / PIT_SPEED_MPS, times[0] + (times[-1] - times[0]) * .5)
        shift = np.interp(shape.lane_end_m, metres, times)
        after = metres > shape.lane_end_m
        scale = (times[-1] - exit_time) / max(times[-1] - shift, 1e-6)
        times = np.r_[times[0], exit_time, exit_time + (times[after] - shift) * scale]
        metres = np.r_[0.0, shape.lane_end_m, metres[after]]
    if grid_offset is not None:
        join = 150.0
        away, covered = _launch(grid_offset, join)
        shift, after = np.interp(join, metres, times), metres > join
        scale = (times[-1] - begin - away[-1]) / (times[-1] - shift)
        times = np.r_[begin + away, begin + away[-1] + (times[after] - shift) * scale]
        metres = np.r_[covered, metres[after]]
    order = np.r_[True, np.diff(times) > 1e-6]
    return times[order], np.maximum.accumulate(metres[order])


def simulate_motion(header: dict, motion: dict, model: RaceModel, worlds: RaceWorlds) -> bytes:
    shape = lap_shape(header, motion)
    world = featured_world(worlds)
    line, pitted = worlds.line_time[world], worlds.pitted[world]
    finish = float(np.nanmax(line)) + 25
    grid = np.arange(0, finish, 1 / RATE_HZ)
    length = shape.length_m
    drivers, blocks = [], []
    loss_in = model.pit_loss_s * model.in_lap_share
    slot = worlds.grid.astype(int) - 1
    for d, driver in enumerate(model.driver_ids):
        last = int(min(worlds.retired_lap[world, d] - 1, model.laps))
        offset = -(14.0 + 8.0 * slot[d])
        times, metres = [np.array([0.0])], [np.array([offset])]
        for lap in range(1, last + 1):
            t, s = _lap_knots(shape, line[d, lap - 1], line[d, lap], entering=bool(pitted[d, lap]),
                              leaving=bool(lap > 1 and pitted[d, lap - 1]), loss_in=loss_in,
                              grid_offset=offset if lap == 1 else None)
            times.append(t[1:])
            metres.append(s[1:] + (lap - 1) * length)
        pace = float(np.median(model.condition[2:]))
        share = np.linspace(0, .45, 40)[1:]
        times.append((line[d, last] if last else 0.0) + share * pace * 1.3)
        metres.append(np.interp(share, np.linspace(0, 1, KNOTS), shape.distance) * length + last * length)
        t, s = np.concatenate(times), np.concatenate(metres)
        distance = np.interp(grid, t, s)
        distance = np.maximum.accumulate(gaussian_filter1d(distance, 1.2, mode="nearest"))
        lateral = np.full(len(grid), (2.3 if slot[d] % 2 == 0 else -2.3)) * np.exp(-np.maximum(grid - 4, 0) / 5)
        for stop in np.flatnonzero(pitted[d]):
            centre = stop * length
            near = (distance > centre + shape.lane_start_m) & (distance < centre + shape.lane_end_m)
            lateral[near] = np.interp(distance[near] - centre, shape.lane[:, 0], shape.lane[:, 1])
        lateral = gaussian_filter1d(lateral, 2.0, mode="nearest")
        centimetres = np.round(distance * 100).astype(np.int64)
        drivers.append({"driver_id": driver, "start_m": centimetres[0] / 100, "active": [0.0, round(float(min(t[-1], grid[-1])), 2)]})
        blocks += [np.clip(np.diff(centimetres, prepend=centimetres[0]), 0, 32767).astype("<i2").tobytes(),
                   np.round(lateral * 100).astype("<i2").tobytes()]
    return encode({"schema_version": SCHEMA_VERSION, "slug": header["slug"], "quality": "simulated",
                   "method": "simulated lap times on a recorded lap shape", "source": "f1_racelab.strategy.race_engine",
                   "rate_hz": RATE_HZ, "samples": len(grid), "race_start_seconds": 0, "coordinate_unit": "metre",
                   "track": header["track"], "drivers": drivers, "diagnostics": {}}, b"".join(blocks))
