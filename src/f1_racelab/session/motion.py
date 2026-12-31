"""True-scale car motion for the 2D map and the 3D circuit.

OpenF1 publishes approximate car positions at roughly 4 Hz with irregular
timestamps, in decimetres. Joining those points directly makes cars surge, stop
and cut corners. This module fuses them with the car's own speed channel:

1. Every on-track sample refines a closed 3D reference line (x, y, z in metres).
2. Each sample is projected to distance along that line, ``s_measured(t)``.
3. Speed is integrated to ``D(t)``. It is smooth but drifts slowly.
4. The drift ``s_measured - D`` is smoothed in time and added back, so motion
   keeps the smoothness of the speed sensor and the location of the GPS.

The result is always *estimated*. It is a renderer sidecar on the replay clock:
official laps, gaps and classification still come only from RaceState events.
"""
from __future__ import annotations

import argparse
import gzip
import json
import struct
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d

from f1_racelab.data.openf1_qualifying import OpenF1Client
from f1_racelab.session.catalog import PACK_ROOT, SESSIONS, ReplaySpec

MOTION_ROOT = PACK_ROOT.parent / "replay_motion"
MAGIC = b"F1MO"
SCHEMA_VERSION = 1
UNITS_PER_METRE = 10.0  # Checked against published lap lengths; see docs/MOTION_PIPELINE.md.
RATE_HZ = 4
LINE_STEP_M = 4.0
ON_TRACK_M = 14.0
DRIFT_SIGMA_S = 2.0
LATERAL_SIGMA_S = 0.7
OFFICIAL_LENGTH_M = {"monza-2025": 5793.0, "monaco-2023": 3337.0, "brazil-2024": 4309.0}


@dataclass(frozen=True)
class Line:
    """Closed reference line with one row per equal step of horizontal distance."""

    xyz: np.ndarray

    @property
    def step(self) -> float:
        return self.length / len(self.xyz)

    @property
    def length(self) -> float:
        return float(np.hypot(*(np.roll(self.xyz, -1, 0) - self.xyz)[:, :2].T).sum())

    @property
    def normals(self) -> np.ndarray:
        """Unit vectors to the left of travel."""
        tangent = np.roll(self.xyz, -1, 0)[:, :2] - np.roll(self.xyz, 1, 0)[:, :2]
        tangent /= np.maximum(np.hypot(*tangent.T), 1e-9)[:, None]
        return np.column_stack([-tangent[:, 1], tangent[:, 0]])

    def nearest(self, xy: np.ndarray, indices: np.ndarray) -> tuple[float, float]:
        """Distance along the line and signed left offset, searching ``indices``."""
        delta = xy - self.xyz[indices, :2]
        best = int(indices[int(np.argmin((delta ** 2).sum(1)))])
        offset = xy - self.xyz[best, :2]
        normal = self.normals_cached[best]
        tangent = np.array([normal[1], -normal[0]])
        return best * self.step + float(offset @ tangent), float(offset @ normal)

    def __post_init__(self) -> None:
        object.__setattr__(self, "normals_cached", self.normals)

    normals_cached: np.ndarray = None  # type: ignore[assignment]


def resample_closed(points: np.ndarray, step: float = LINE_STEP_M) -> np.ndarray:
    closed = np.vstack([points, points[:1]])
    distance = np.r_[0.0, np.cumsum(np.hypot(*np.diff(closed[:, :2], axis=0).T))]
    keep = np.r_[True, np.diff(distance) > 1e-6]
    closed, distance = closed[keep], distance[keep]
    count = max(8, round(distance[-1] / step))
    at = np.arange(count) * distance[-1] / count
    return np.column_stack([np.interp(at, distance, closed[:, axis]) for axis in range(3)])


def refine_line(seed_xy: np.ndarray, samples: np.ndarray, rounds: int = 4) -> Line:
    """Median of every car's path, smoothed, starting from the coarse replay outline."""
    from scipy.spatial import cKDTree

    line = Line(resample_closed(np.column_stack([seed_xy, np.zeros(len(seed_xy))])))
    for turn in range(rounds):
        reach = 45.0 if turn == 0 else ON_TRACK_M
        distance, index = cKDTree(line.xyz[:, :2]).query(samples[:, :2])
        near = distance < reach
        index, points = index[near], samples[near]
        offset = ((points[:, :2] - line.xyz[index, :2]) * line.normals_cached[index]).sum(1)
        order = np.argsort(index, kind="stable")
        rows, starts = np.unique(index[order], return_index=True)
        lateral = np.array([np.median(part) for part in np.split(offset[order], starts[1:])])
        height = np.array([np.median(part) for part in np.split(points[order, 2], starts[1:])])
        count = len(line.xyz)
        every = np.arange(count)
        lateral = np.interp(every, rows, lateral, period=count)
        height = np.interp(every, rows, height, period=count)
        lateral = gaussian_filter1d(lateral, 2.0, mode="wrap")
        height = gaussian_filter1d(height, 6.0, mode="wrap")
        xy = line.xyz[:, :2] + line.normals_cached * lateral[:, None]
        xy = gaussian_filter1d(xy, 1.2, axis=0, mode="wrap")
        line = Line(resample_closed(np.column_stack([xy, height])))
    return line


def integrate_speed(times: np.ndarray, speed_mps: np.ndarray, grid: np.ndarray) -> np.ndarray:
    """Distance travelled on ``grid`` (trapezoidal), zero outside sensor coverage."""
    if len(times) < 2:
        return np.zeros_like(grid)
    speed = np.interp(grid, times, speed_mps, left=0.0, right=0.0)
    return np.r_[0.0, np.cumsum((speed[1:] + speed[:-1]) / 2 * np.diff(grid))]


def _smooth_samples(times: np.ndarray, values: np.ndarray, grid: np.ndarray, sigma_s: float) -> np.ndarray:
    """Gaussian-weighted mean of irregular samples, held constant across gaps."""
    rate = 1.0 / (grid[1] - grid[0])
    index = np.clip(np.round((times - grid[0]) * rate).astype(int), 0, len(grid) - 1)
    weight = np.bincount(index, minlength=len(grid)).astype(float)
    total = np.bincount(index, weights=values, minlength=len(grid))
    smooth_weight = gaussian_filter1d(weight, sigma_s * rate, mode="constant")
    smooth_total = gaussian_filter1d(total, sigma_s * rate, mode="constant")
    known = smooth_weight > 1e-3
    if not known.any():
        return np.zeros_like(grid)
    return np.interp(grid, grid[known], smooth_total[known] / smooth_weight[known])


def track_distance(line: Line, times: np.ndarray, xy: np.ndarray, travelled: np.ndarray,
                   ) -> tuple[np.ndarray, np.ndarray]:
    """Unwrapped distance and lateral offset per sample.

    The search window follows the integrated speed, so nearby but separate parts
    of the circuit (hairpins, parallel straights) are not confused.
    """
    count, length = len(line.xyz), line.length
    everywhere = np.arange(count)
    window = np.arange(-int(110 / line.step), int(110 / line.step) + 1)
    distance, lateral = np.empty(len(times)), np.empty(len(times))
    drift, misses = None, 0
    for i in range(len(times)):
        if drift is None or misses > 12:
            s, d = line.nearest(xy[i], everywhere)
            expected = travelled[i] if drift is None else travelled[i] + drift
        else:
            expected = travelled[i] + drift
            s, d = line.nearest(xy[i], (int(expected / line.step) + window) % count)
        s += round((expected - s) / length) * length
        distance[i], lateral[i] = s, d
        if abs(d) > 60:
            misses += 1
            continue
        misses = 0
        drift = s - travelled[i] if drift is None else drift + 0.25 * (s - travelled[i] - drift)
    return distance, lateral


def limit_steps(distance: np.ndarray, speed_mps: np.ndarray, dt: float) -> np.ndarray:
    """Forward-only motion that may catch up with a position jump only slightly faster than the car drives."""
    steps = np.maximum(speed_mps, np.r_[speed_mps[1:], speed_mps[-1]]) * 1.12 + 2.5
    result = distance.copy()
    for i in range(1, len(result)):
        result[i] = min(max(distance[i], result[i - 1]), result[i - 1] + steps[i - 1] * dt)
    return result


def repair_speed(location: np.ndarray, car: np.ndarray, window: int = 41, tolerance_mps: float = 15.0) -> np.ndarray:
    """Replace a frozen or missing speed feed with speed measured from position.

    Healthy feeds differ from position speed only for moments, so a rolling
    median over about ten seconds singles out real sensor failures.
    """
    span = 3
    if len(location) < 2 * span + 2 or len(car) < window:
        return car
    middle = location[span:-span]
    elapsed = location[2 * span:, 0] - location[:-2 * span, 0]
    moved = np.hypot(*(location[2 * span:, 1:3] - location[:-2 * span, 1:3]).T)
    measured = np.clip(np.interp(car[:, 0], middle[:, 0], moved / np.maximum(elapsed, 0.1)), 0, 105)
    error = np.pad(np.abs(car[:, 1] - measured), window // 2, mode="edge")
    broken = np.median(np.lib.stride_tricks.sliding_window_view(error, window), axis=1) > tolerance_mps
    return np.column_stack([car[:, 0], np.where(broken, measured, car[:, 1])])


@dataclass(frozen=True)
class DriverMotion:
    distance_m: np.ndarray
    lateral_m: np.ndarray
    active: tuple[float, float] | None


def fuse_driver(line: Line, location: np.ndarray, car: np.ndarray, grid: np.ndarray, lag_s: float = 0.0,
                ) -> DriverMotion:
    """``location`` rows are t, x, y, z in metres; ``car`` rows are t, speed in m/s."""
    empty = DriverMotion(np.zeros_like(grid), np.zeros_like(grid), None)
    if len(location) < 10 or len(car) < 10:
        return empty
    car = repair_speed(location, car)
    times = location[:, 0] + lag_s
    travelled = integrate_speed(car[:, 0], car[:, 1], grid)
    distance, lateral = track_distance(line, times, location[:, 1:3], np.interp(times, grid, travelled))
    drift = _smooth_samples(times, distance - np.interp(times, grid, travelled), grid, DRIFT_SIGMA_S)
    sensor = np.interp(grid, car[:, 0], car[:, 1], left=0.0, right=0.0)
    fused = limit_steps(travelled + drift, sensor, grid[1] - grid[0])
    offset = _smooth_samples(times, np.clip(lateral, -60, 60), grid, LATERAL_SIGMA_S)
    moving = np.flatnonzero(np.interp(grid, car[:, 0], car[:, 1], left=0, right=0) > 1.0)
    if not len(moving):
        return empty
    end = min(grid[moving[-1]] + 20.0, times[-1], car[-1, 0])
    return DriverMotion(fused, offset, (float(max(grid[0], times[0])), float(end)))


def _seconds(rows: list[dict], origin: datetime) -> np.ndarray:
    base = np.datetime64(origin.replace(tzinfo=None), "us")
    stamps = np.array([row["date"][:26].replace("+00:00", "") for row in rows], dtype="datetime64[us]")
    return (stamps - base) / np.timedelta64(1, "s")


def _ordered(rows: np.ndarray) -> np.ndarray:
    rows = rows[np.argsort(rows[:, 0], kind="stable")]
    return rows[np.r_[True, np.diff(rows[:, 0]) > 1e-4]]


def load_driver(client: OpenF1Client, spec: ReplaySpec, number: int) -> tuple[np.ndarray, np.ndarray]:
    rows = client.get("location", session_key=spec.session_key, driver_number=number)
    where = np.column_stack([_seconds(rows, spec.clock_origin),
                             np.array([[r["x"] or 0, r["y"] or 0, r["z"] or 0] for r in rows], float)
                             / UNITS_PER_METRE]) if rows else np.empty((0, 4))
    where = where[(where[:, 0] >= 0) & (np.abs(where[:, 1:3]).sum(1) > 0)]
    rows = client.get("car_data", session_key=spec.session_key, driver_number=number)
    car = np.column_stack([_seconds(rows, spec.clock_origin),
                           np.array([r["speed"] or 0 for r in rows], float) / 3.6]) if rows else np.empty((0, 2))
    car = car[(car[:, 0] >= 0) & (car[:, 1] < 110)]
    return _ordered(where) if len(where) else where, _ordered(car) if len(car) else car


def _lap_finishes(pack: dict) -> dict[str, np.ndarray]:
    laps: dict[str, list[float]] = {}
    for event in pack["events"]:
        if event["type"] == "lap":
            laps.setdefault(event["payload"]["driver_id"], []).append(event["session_time_seconds"])
    return {driver: np.array(sorted(times)) for driver, times in laps.items()}


def _line_crossings(grid: np.ndarray, motions: dict[str, DriverMotion], finishes: dict[str, np.ndarray],
                    ) -> np.ndarray:
    found = []
    for driver, motion in motions.items():
        if motion.active and driver in finishes:
            times = finishes[driver][(finishes[driver] > motion.active[0]) & (finishes[driver] < motion.active[1])]
            found.append(np.interp(times, grid, motion.distance_m))
    return np.concatenate(found) if found else np.empty(0)


def _circular_offset(values: np.ndarray, length: float) -> float:
    angle = np.angle(np.exp(2j * np.pi * values / length).mean())
    centre = angle / (2 * np.pi) * length
    residual = (values - centre + length / 2) % length - length / 2
    return float((centre + np.median(residual)) % length)


def _pit_lane(line: Line, grid: np.ndarray, motions: dict[str, DriverMotion], start: float) -> list[list[float]]:
    """Median lateral path of cars held at pit-lane speed beside the circuit."""
    count = len(line.xyz)
    buckets: list[list[float]] = [[] for _ in range(count)]
    for motion in motions.values():
        if not motion.active:
            continue
        speed = np.gradient(motion.distance_m, grid)
        lane = (speed > 8) & (speed < 24) & (np.abs(motion.lateral_m) > 7) & (np.abs(motion.lateral_m) < 45)
        lane &= (grid > start + 120) & (grid < motion.active[1] - 120)
        for s, d in zip(motion.distance_m[lane], motion.lateral_m[lane]):
            buckets[int(s / line.step) % count].append(float(d))
    filled = np.array([len(bucket) >= 6 for bucket in buckets])
    if filled.sum() < 20:
        return []
    # Keep the longest run, bridging short gaps, on the closed line.
    doubled = np.r_[filled, filled]
    hits = np.flatnonzero(doubled)
    runs = np.split(hits, np.flatnonzero(np.diff(hits) > 12) + 1)
    best = max(runs, key=lambda run: run[-1] - run[0] if run[-1] - run[0] < count else 0)
    offsets = np.array([np.median(buckets[i % count]) for i in best])
    offsets = gaussian_filter1d(offsets, 3.0, mode="nearest")
    return [[round(i * line.step, 1), round(float(d), 2)] for i, d in zip(best, offsets)]


def build_motion(spec: ReplaySpec, pack: dict, client: OpenF1Client) -> tuple[dict, bytes]:
    numbers = [driver["number"] for driver in pack["drivers"]]
    raw = {str(number): load_driver(client, spec, number) for number in numbers}
    duration = max(rows[-1][0] for rows in pack["locations"].values() if rows)
    grid = np.arange(0, duration + 1 / RATE_HZ, 1 / RATE_HZ)
    start = next(event["session_time_seconds"] for event in pack["events"]
                 if event["type"] == "race_control" and event["payload"]["message"] == "SESSION STARTED")
    racing = np.vstack([where[where[:, 0] > start][:, 1:4] for where, _ in raw.values() if len(where)])
    line = refine_line(np.array(pack["geometry"]["centerline_xy"]) / UNITS_PER_METRE, racing)

    def spread(lag: float, drivers: list[str]) -> float:
        errors = []
        for driver in drivers:
            where, car = raw[driver]
            window = (where[:, 0] > start + 600) & (where[:, 0] < start + 1100)
            times = where[window, 0] + lag
            if len(times) < 100:
                continue
            travelled = np.interp(times, grid, integrate_speed(car[:, 0], car[:, 1], grid))
            distance, lateral = track_distance(line, times, where[window, 1:3], travelled)
            drift = distance - travelled
            trend = _smooth_samples(times, drift, grid, DRIFT_SIGMA_S)
            errors.append((drift - np.interp(times, grid, trend))[np.abs(lateral) < ON_TRACK_M])
        return float(np.std(np.concatenate(errors)))

    probe = [driver for driver, (where, car) in raw.items() if len(where) and len(car)][:4]
    lags = np.arange(-1.0, 1.01, 0.2)
    spreads = [spread(float(lag), probe) for lag in lags]
    lag = float(lags[int(np.argmin(spreads))])
    motions = {driver: fuse_driver(line, where, car, grid, lag) for driver, (where, car) in raw.items()}

    # The timing loop defines zero distance: the median place where official laps end.
    finishes = _lap_finishes(pack)
    crossings = _line_crossings(grid, motions, finishes)
    zero = _circular_offset(crossings, line.length)
    shift = round(zero / line.step)
    line = Line(np.roll(line.xyz, -shift, axis=0))
    zero = shift * line.step
    error = (crossings - zero + line.length / 2) % line.length - line.length / 2
    motions = {driver: DriverMotion(motion.distance_m - zero, motion.lateral_m, motion.active)
               for driver, motion in motions.items()}

    pit = _pit_lane(line, grid, motions, start)
    origin = line.xyz.mean(0)
    origin[2] = line.xyz[:, 2].min()
    header = {
        "schema_version": SCHEMA_VERSION, "slug": spec.slug, "quality": "estimated",
        "method": "speed-integrated distance with position drift correction",
        "source": "OpenF1 v1 location and car_data", "rate_hz": RATE_HZ, "samples": len(grid),
        "race_start_seconds": start, "coordinate_unit": "metre",
        "track": {"length_m": round(line.length, 2), "official_length_m": OFFICIAL_LENGTH_M.get(spec.slug),
                  "elevation_range_m": round(float(np.ptp(line.xyz[:, 2])), 2),
                  "origin_provider_m": [round(float(v), 3) for v in origin],
                  "line_xyz": np.round(line.xyz - origin, 3).tolist(), "pit_lane_sd": pit},
        "drivers": [], "diagnostics": {
            "position_lag_seconds": round(lag, 2), "sample_noise_m": round(min(spreads), 2),
            "timing_line_error_m": {"median_abs": round(float(np.median(np.abs(error))), 2),
                                    "p90_abs": round(float(np.percentile(np.abs(error), 90)), 2),
                                    "laps": len(error)}},
    }
    blocks = []
    for driver, motion in motions.items():
        centimetres = np.round(motion.distance_m * 100).astype(np.int64)
        steps = np.clip(np.diff(centimetres, prepend=centimetres[0]), 0, 32767).astype("<i2")
        side = np.round(motion.lateral_m * 100).astype("<i2")
        header["drivers"].append({"driver_id": driver, "start_m": centimetres[0] / 100,
                                  "active": [round(v, 2) for v in motion.active] if motion.active else None})
        blocks += [steps.tobytes(), side.tobytes()]
    return header, b"".join(blocks)


def encode(header: dict, body: bytes) -> bytes:
    """Magic, little-endian header length, UTF-8 JSON padded to 4 bytes, int16 columns."""
    text = json.dumps(header, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    return MAGIC + struct.pack("<I", len(text)) + text + body


def decode(payload: bytes) -> tuple[dict, dict[str, tuple[np.ndarray, np.ndarray]]]:
    if payload[:4] != MAGIC:
        raise ValueError("Not a motion artifact")
    size = struct.unpack("<I", payload[4:8])[0]
    header = json.loads(payload[8:8 + size])
    if header.get("schema_version") != SCHEMA_VERSION:
        raise ValueError("Unsupported motion schema version")
    count = header["samples"]
    columns = np.frombuffer(payload, "<i2", offset=8 + size)
    if len(columns) != 2 * count * len(header["drivers"]):
        raise ValueError("Motion artifact is truncated")
    result = {}
    for i, driver in enumerate(header["drivers"]):
        steps, side = columns[2 * i * count:(2 * i + 1) * count], columns[(2 * i + 1) * count:(2 * i + 2) * count]
        result[driver["driver_id"]] = (driver["start_m"] + np.cumsum(steps.astype(np.int64)) / 100, side / 100)
    return header, result


def motion_path(slug: str, root: Path = MOTION_ROOT) -> Path:
    return root / f"{slug}.motion.gz"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--session", choices=[*SESSIONS, "all"], default="all")
    args = parser.parse_args()
    MOTION_ROOT.mkdir(parents=True, exist_ok=True)
    for slug in SESSIONS if args.session == "all" else [args.session]:
        spec = SESSIONS[slug]
        with gzip.open(spec.pack_path, "rt", encoding="utf-8") as handle:
            pack = json.load(handle)
        with OpenF1Client(offline=True) as client:
            header, body = build_motion(spec, pack, client)
        target = motion_path(slug)
        partial = target.with_suffix(".partial")
        partial.write_bytes(gzip.compress(encode(header, body), 6, mtime=0))
        partial.replace(target)
        track = header["track"]
        print(slug, f"{target.stat().st_size / 1e6:.2f} MB", {k: track[k] for k in (
            "length_m", "official_length_m", "elevation_range_m")}, "pit points", len(track["pit_lane_sd"]),
            header["diagnostics"], flush=True)


if __name__ == "__main__":
    main()
