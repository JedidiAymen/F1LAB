"""Synthetic race with known pace, so calibration and race logic have right answers."""
from dataclasses import replace

import numpy as np
import pytest
from pydantic import ValidationError

from f1_racelab.session.motion import decode
from f1_racelab.strategy.race_engine import (
    COMPOUNDS,
    RaceStart,
    Scenario,
    Stop,
    TyrePlan,
    calibrate,
    run_scenario,
    run_worlds,
)
from f1_racelab.strategy.race_motion import lap_shape, simulate_motion

LAPS, DRIVERS = 40, 10
PACE = np.linspace(-.6, .9, DRIVERS)


@pytest.fixture(scope="module")
def pack() -> dict:
    rng = np.random.default_rng(0)
    events, intervals = [], {}
    for d in range(DRIVERS):
        driver, clock, stop = str(d + 1), 10.0 + d * .3, 14 + d
        def add(kind: str, seconds: float, **payload):
            events.append({"type": kind, "session_time_seconds": seconds, "payload": {"driver_id": driver, **payload}})  # noqa: B023
        add("position", 0, position=d + 1)
        add("stint", 0, lap_start=1, compound="MEDIUM", tyre_age_at_start=0)
        add("stint", 0, lap_start=stop + 1, compound="HARD", tyre_age_at_start=0)
        for lap in range(1, LAPS + 1):
            hard = lap > stop
            age = lap - stop - 1 if hard else lap - 1
            time = 90 - .03 * lap + PACE[d] + (.4 + .02 * age if hard else .05 * age) + rng.normal(0, .08)
            time += 14 if lap == stop else 8 if lap == stop + 1 else 4 if lap == 1 else 0
            clock += time
            add("lap", clock, lap_number=lap, lap_duration_seconds=time)
        intervals[driver] = [[t, 0, 5.0, None, None] for t in range(0, 4000, 4)]
    return {"slug": "monza-2025", "drivers": [{"driver_id": str(d + 1)} for d in range(DRIVERS)],
            "events": events, "intervals": intervals}


@pytest.fixture(scope="module")
def model(pack):
    return calibrate(pack)


def test_calibration_recovers_known_pace_pit_loss_and_plans(model):
    assert model.driver_s == pytest.approx(PACE - np.median(PACE), abs=.1)
    assert model.pit_loss_s == pytest.approx(22, abs=.5)
    assert model.pit_loss_source == "measured"
    assert model.available == ["MEDIUM", "HARD"]
    medium, hard = COMPOUNDS.index("MEDIUM"), COMPOUNDS.index("HARD")
    assert model.wear_s[medium] > model.wear_s[hard] > 0
    assert model.plans[0].stops == (Stop(lap=14, compound="HARD"),)


def test_same_seed_repeats_and_other_luck_is_shared(model):
    scenario = Scenario(worlds=60)
    first, second = run_worlds(model, scenario), run_worlds(model, scenario)
    np.testing.assert_array_equal(first.finish, second.finish)
    faster = run_worlds(model, scenario.model_copy(update={"driver_id": "8", "pace_delta_s": -1.0}))
    np.testing.assert_array_equal(first.retired_lap, faster.retired_lap)
    assert faster.finish[:, 7].mean() < first.finish[:, 7].mean()


def test_race_invariants(model):
    result = run_worlds(model, Scenario(worlds=80))
    assert (np.sort(result.finish, 1) == np.arange(1, DRIVERS + 1)).all()
    steps = np.diff(result.line_time, axis=2)
    assert (steps[np.isfinite(steps)] > 0).all()
    for d in range(DRIVERS):
        laps = np.arange(LAPS + 1)[None, :]
        assert (np.isnan(result.line_time[:, d]) == (laps >= result.retired_lap[:, d, None])).all()


def test_fixed_safety_car_bunches_field_and_triggers_early_stops(model):
    quiet = {"worlds": 40, "retirements": False}
    clear = run_worlds(model, Scenario(safety_car="none", **quiet))
    caution = run_worlds(model, Scenario(safety_car="fixed", safety_car_lap=10, **quiet))
    assert not clear.safety_car.any()
    assert caution.safety_car[:, 10:14].all() and not caution.safety_car[:, 14:].any()
    def spread(r):
        return np.median(np.ptp(r.line_time[:, :, 13], axis=1))
    assert spread(caution) < spread(clear)
    assert caution.pitted[:, 0, 10].all()


def test_grid_change_moves_the_other_cars_and_plan_is_used(model):
    plan = TyrePlan(start="HARD", stops=(Stop(lap=20, compound="MEDIUM"),))
    summary = run_scenario(model, Scenario(driver_id="10", grid=1, plan=plan, safety_car="none", retirements=False, worlds=60))
    car = next(row for row in summary["featured"]["race"] if row["driver_id"] == "10")
    assert car["pit_laps"] == [20]
    assert car["grid"] == 1 and sorted(row["grid"] for row in summary["featured"]["race"]) == list(range(1, DRIVERS + 1))
    assert car["compounds"][0] == "HARD" and car["compounds"][-1] == "MEDIUM"
    change = summary["comparison"]
    assert change["scenario"]["expected_position"] < change["recorded_plan"]["expected_position"]
    assert sum(row["win"] for row in summary["drivers"]) == pytest.approx(1)


@pytest.mark.parametrize("change", [
    {"driver_id": "99"}, {"grid": 2}, {"safety_car": "fixed"},
    {"driver_id": "1", "plan": {"start": "SOFT"}},
    {"driver_id": "1", "plan": {"start": "HARD", "stops": [{"lap": 40, "compound": "HARD"}]}},
    {"driver_id": "1", "plan": {"start": "HARD", "stops": [{"lap": 9, "compound": "HARD"}, {"lap": 9, "compound": "HARD"}]}},
])
def test_impossible_scenarios_are_rejected(model, change):
    with pytest.raises(ValueError):
        run_worlds(model, Scenario(worlds=20, **change))


def test_scenario_schema_is_bounded():
    for change in ({"worlds": 10_000}, {"pace_delta_s": 9}, {"unknown": 1}, {"plan": {"start": "BANANA"}}):
        with pytest.raises(ValidationError):
            Scenario(**change)


def test_simulated_motion_hits_every_line_crossing_and_uses_the_pit_lane(model):
    length, rate, lap = 5000.0, 4, 80.0
    t = np.arange(0, 800, 1 / rate)
    s = t / lap * length + 200 * np.sin(t / lap * 2 * np.pi)
    header = {"slug": "monza-2025", "rate_hz": rate, "samples": len(t), "race_start_seconds": 0,
              "track": {"length_m": length, "pit_lane_sd": [[4700 + k * 50, 16.0] for k in range(13)]},
              "drivers": [{"driver_id": "1", "active": [0, 790]}]}
    motion = {"1": (s, np.zeros_like(s))}
    shape = lap_shape(header, motion)
    assert shape.lane_start_m == -300 and shape.lane_end_m == 300
    worlds = run_worlds(model, Scenario(worlds=30))
    out, cars = decode(simulate_motion(header, motion, model, worlds))
    assert out["quality"] == "simulated"
    from f1_racelab.strategy.race_engine import featured_world
    world = featured_world(worlds)
    grid = np.arange(out["samples"]) / rate
    for d, driver in enumerate(model.driver_ids):
        distance, lateral = cars[driver]
        assert (np.diff(distance) >= 0).all()
        lines = worlds.line_time[world, d, 1:]
        lines = lines[np.isfinite(lines)]
        crossing = np.interp(np.arange(1, len(lines) + 1) * length, distance, grid)
        assert np.abs(crossing - lines).max() < 1.0
        assert distance[0] == pytest.approx(-(14 + 8 * d), abs=2)  # Cars line up in grid order.
        assert (lateral.max() > 12) == bool(worlds.pitted[world, d].any())


def test_cautions_happen_as_often_as_stated(model):
    rules = replace(model.assumptions, safety_car_per_race=.6, virtual_safety_car_per_race=.3, red_flag_per_race=.2)
    caution = run_worlds(replace(model, assumptions=rules), Scenario(worlds=1000)).caution
    for code, expected in ((1, .6), (2, .3), (3, .2)):
        assert (caution == code).any(1).mean() == pytest.approx(expected, abs=.09)
    assert not (run_worlds(replace(model, assumptions=rules), Scenario(worlds=300, red_flags=False)).caution == 3).any()


def test_red_flag_closes_the_field(model):
    rules = replace(model.assumptions, safety_car_per_race=0., virtual_safety_car_per_race=0., red_flag_per_race=.99)
    result = run_worlds(replace(model, assumptions=rules), Scenario(worlds=60, retirements=False, penalties=False))
    checked = 0
    for world, laps in enumerate(result.caution == 3):
        lap = int(laps.argmax())
        if laps.any() and 5 < lap < LAPS - 1:
            assert np.ptp(result.line_time[world, :, lap]) < 15
            checked += 1
    assert checked > 10


def test_penalties_are_added_to_the_finish(model):
    rules = replace(model.assumptions, penalty_per_car=.5)
    fined = run_worlds(replace(model, assumptions=rules), Scenario(worlds=200, retirements=False))
    clean = run_worlds(replace(model, assumptions=rules), Scenario(worlds=200, retirements=False, penalties=False))
    assert (fined.penalty > 0).mean() == pytest.approx(.5, abs=.08)
    assert not (clean.penalty > 0).any()
    assert (fined.finish != clean.finish).any()


def test_mid_race_start_continues_from_the_given_order(model):
    clock = np.arange(DRIVERS)[::-1] * 30.0  # The slowest car leads by a wide margin.
    alive = np.ones(DRIVERS, bool)
    alive[3] = False
    start = RaceStart(LAPS - 2, clock, np.full(DRIVERS, 2), np.full(DRIVERS, 5.), alive)
    quiet = Scenario(worlds=50, retirements=False, safety_car="none", red_flags=False, penalties=False)
    finish = run_worlds(replace(model, plans=[TyrePlan(start="HARD")] * DRIVERS), quiet, start).finish
    assert (finish[:, -1] == 1).all()
    assert (finish[:, 3] == DRIVERS).all()
