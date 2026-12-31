"""Synthetic checks for the fused motion artifact; no provider data needed."""
import gzip

import numpy as np
import pytest
from fastapi.testclient import TestClient

from f1_racelab.api import create_app
from f1_racelab.session.motion import (
    Line,
    decode,
    encode,
    fuse_driver,
    refine_line,
    repair_speed,
    resample_closed,
)

RADIUS = 500.0


def circle(count: int = 60, radius: float = RADIUS) -> np.ndarray:
    angle = np.linspace(0, 2 * np.pi, count, endpoint=False)
    return np.column_stack([radius * np.cos(angle), radius * np.sin(angle), 10 * np.sin(angle)])


def test_line_length_and_left_normal():
    line = Line(resample_closed(circle(2000)))
    assert line.length == pytest.approx(2 * np.pi * RADIUS, rel=1e-3)
    distance, left = line.nearest(np.array([RADIUS - 5, 0.0]), np.arange(len(line.xyz)))
    assert distance == pytest.approx(0, abs=.1)
    assert left == pytest.approx(5, abs=.1)  # The inside of an anticlockwise circle is on the left.


def test_refined_line_recovers_shape_and_height_from_noisy_samples():
    rng = np.random.default_rng(2)
    points = np.tile(circle(3000), (8, 1)) + rng.normal(0, 1.5, (24000, 3))
    line = refine_line(circle(40)[:, :2], points)
    assert np.abs(np.hypot(*line.xyz[:, :2].T) - RADIUS).max() < 1.5
    assert np.ptp(line.xyz[:, 2]) == pytest.approx(20, abs=1)


def test_fusion_is_smooth_accurate_and_monotonic_with_jittered_timestamps():
    rng = np.random.default_rng(4)
    line = Line(resample_closed(circle(2000)))
    grid = np.arange(0, 200, .25)
    truth = 60 * grid + 120 * np.sin(grid / 8)
    speed = np.gradient(truth, grid)
    times = np.sort(rng.uniform(0, 199, 800))
    noisy = np.interp(times + rng.normal(0, .08, 800), grid, truth) / RADIUS
    location = np.column_stack([times, RADIUS * np.cos(noisy), RADIUS * np.sin(noisy), np.zeros(800)])
    motion = fuse_driver(line, location, np.column_stack([grid, speed]), grid)
    error = motion.distance_m - truth
    error -= np.median(error)
    assert np.std(error[20:-20]) < 2.0
    assert (np.diff(motion.distance_m) >= 0).all()
    raw_speed = np.diff(np.interp(grid, times, noisy * RADIUS)) * 4
    fused_speed = np.diff(motion.distance_m) * 4
    assert np.std(np.diff(fused_speed[20:-20])) < .1 * np.std(np.diff(raw_speed[20:-20]))


def test_missing_inputs_are_inactive():
    line = Line(resample_closed(circle(500)))
    assert fuse_driver(line, np.empty((0, 4)), np.empty((0, 2)), np.arange(0, 9, .25)).active is None


def artifact() -> bytes:
    header = {"schema_version": 1, "samples": 3, "drivers": [{"driver_id": "1", "start_m": 5.0, "active": [0, 1]}]}
    return encode(header, np.array([0, 100, 250, 10, -20, 30], "<i2").tobytes())


def test_codec_round_trip_and_truncation():
    header, motion = decode(artifact())
    assert header["samples"] == 3
    assert motion["1"][0].tolist() == [5, 6, 8.5]
    assert motion["1"][1].tolist() == [.1, -.2, .3]
    with pytest.raises(ValueError, match="truncated"):
        decode(artifact()[:-2])


def test_motion_endpoint(tmp_path):
    client = TestClient(create_app(motion_root=tmp_path))
    assert client.get("/api/v1/replay/monza-2025/motion").status_code == 503
    assert client.get("/api/v1/replay/nowhere/motion").status_code == 404
    (tmp_path / "monza-2025.motion.gz").write_bytes(gzip.compress(artifact()))
    response = client.get("/api/v1/replay/monza-2025/motion")
    assert response.status_code == 200
    assert decode(response.content)[0]["samples"] == 3


def test_position_jumps_are_absorbed_without_teleporting():
    from f1_racelab.session.motion import limit_steps

    speed = np.full(400, 50.0)
    truth = np.arange(400) * 12.5
    jumped = truth.copy()
    jumped[100:] += 90
    limited = limit_steps(jumped, speed, .25)
    assert np.diff(limited).max() * 4 < 60
    assert limited[-1] == pytest.approx(jumped[-1])


def test_frozen_speed_feed_is_replaced_by_position_speed():
    times = np.arange(0, 300, .25)
    angle = 60 * times / RADIUS
    location = np.column_stack([times, RADIUS * np.cos(angle), RADIUS * np.sin(angle), np.zeros(len(times))])
    speed = np.full(len(times), 60.0)
    healthy = np.column_stack([times, speed])
    np.testing.assert_array_equal(repair_speed(location, healthy), healthy)
    frozen = healthy.copy()
    frozen[300:700, 1] = 0
    assert repair_speed(location, frozen)[:, 1] == pytest.approx(speed, abs=1)
    line, grid = Line(resample_closed(circle(2000))), np.arange(0, 300, .25)
    fused = fuse_driver(line, location, frozen, grid).distance_m
    assert fused[-1] - fused[0] == pytest.approx(60 * (grid[-1] - grid[0]), abs=40)
