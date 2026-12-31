"""Story, pit wall, live state and learning checks on a synthetic race with known events."""
import copy

import numpy as np
import pytest

from f1_racelab.ml.forecast.corpus import Race
from f1_racelab.ml.forecast.forecast import features, grid_odds
from f1_racelab.ml.forecast.learn import learn_passing, learn_rules, learn_tyres
from f1_racelab.session.story import race_story
from f1_racelab.strategy.finder import find_strategies
from f1_racelab.strategy.pit_wall import answer, decisions, question
from f1_racelab.strategy.planner import best_stops
from f1_racelab.strategy.race_engine import GENERIC, Scenario, calibrate
from f1_racelab.strategy.race_state import odds_after, situation

LAPS, CARS = 40, 10


def make_pack(seed: int = 0) -> dict:
    """Car 2 trails car 1 by a second, stops on lap 15 to car 1's lap 18, and comes out ahead."""
    rng = np.random.default_rng(seed)
    events = []
    for d in range(CARS):
        driver, clock, stop = str(d + 1), 10.0 + d, {0: 18, 1: 15}.get(d, 16 + d)
        def add(kind: str, seconds: float, **payload):
            events.append({"type": kind, "session_time_seconds": seconds, "payload": {"driver_id": driver, **payload}})  # noqa: B023
        add("position", 0, position=d + 1)
        add("stint", 0, stint_number=1, lap_start=1, compound="MEDIUM", tyre_age_at_start=0)
        add("stint", 0, stint_number=2, lap_start=stop + 1, compound="HARD", tyre_age_at_start=0)
        for lap in range(1, LAPS + 1):
            fresh = lap > stop
            time = 90 + .15 * d * (d > 1) + (.3 + .02 * (lap - stop - 1) if fresh else .12 * (lap - 1)) + rng.normal(0, .04)
            time += {stop: 14, stop + 1: 8}.get(lap, 0)
            clock += time
            add("lap", clock, lap_number=lap, lap_duration_seconds=time)
    events.append({"type": "track_status", "session_time_seconds": 10 + 90 * 30, "payload": {"status": "safety_car"}})
    return {"slug": "synthetic", "events": events, "intervals": {},
            "drivers": [{"driver_id": str(d + 1), "name": f"Test DRIVER{d + 1}"} for d in range(CARS)]}


@pytest.fixture(scope="module")
def pack() -> dict:
    return make_pack()


def test_story_finds_the_undercut_and_says_when_it_is_known(pack):
    story = race_story(pack)
    undercut = next(m for m in story if m["kind"] == "undercut" and m["drivers"] == ["2", "1"])
    assert undercut["lap"] == 15
    lap_20 = max(e["session_time_seconds"] for e in pack["events"]
                 if e["type"] == "lap" and e["payload"]["lap_number"] == 20 and e["payload"]["driver_id"] in "12")
    assert undercut["known_seconds"] == pytest.approx(lap_20, abs=2)
    assert all(m["known_seconds"] >= m["seconds"] for m in story)
    assert {"caution", "finish", "fastest"} <= {m["kind"] for m in story}


def test_stops_under_a_red_flag_are_not_undercuts(pack):
    stopped = copy.deepcopy(pack)
    stopped["events"].append({"type": "track_status", "session_time_seconds": 10 + 90 * 17.5, "payload": {"status": "red"}})
    assert not [m for m in race_story(stopped, limit=99) if m["kind"] == "undercut" and m["drivers"] == ["2", "1"]]


def test_live_odds_do_not_use_the_future(pack):
    changed = copy.deepcopy(pack)
    for event in changed["events"]:
        payload = event["payload"]
        if event["type"] == "lap" and payload["lap_number"] > 20 and payload["driver_id"] == "1":
            payload["lap_duration_seconds"] += 30
            event["session_time_seconds"] += 600
    changed["events"] = [e for e in changed["events"] if not (e["type"] == "stint" and e["payload"]["lap_start"] > 21)]
    _, _, before = odds_after(pack, 20, LAPS, worlds=60)
    _, _, after = odds_after(changed, 20, LAPS, worlds=60)
    np.testing.assert_array_equal(before.finish, after.finish)


def test_a_stop_in_progress_still_has_time_to_pay(pack):
    model, start, _ = situation(pack, 15, LAPS)
    line = {e["payload"]["driver_id"]: e["session_time_seconds"] for e in pack["events"] if e["type"] == "lap" and e["payload"]["lap_number"] == 15}
    a, b = model.driver_ids.index("1"), model.driver_ids.index("2")
    owed = (start.clock[b] - start.clock[a]) - (line["2"] - line["1"])
    assert owed == pytest.approx((1 - model.in_lap_share) * model.pit_loss_s, abs=.01)


def test_pit_wall_questions_hide_the_answer_and_scores_are_bounded(pack):
    items = decisions(pack, LAPS)
    assert items and len({item.driver_id for item in items}) == len(items)
    asked = question(pack, items[0], LAPS)
    assert not {"team_lap", "team_compound", "team_pitted", "best"} & asked.keys()
    results = {option: answer(pack, items[0], LAPS, option, worlds=100) for option in asked["options"]}
    best = next(iter(results.values()))["best"]
    assert results[best]["score"] == 100
    assert all(0 <= result["score"] <= 100 and 0 <= result["team_score"] <= 100 for result in results.values())
    with pytest.raises(ValueError):
        answer(pack, items[0], LAPS, "WET")


def test_planner_uses_two_dry_tyres_and_survives_the_last_lap(pack):
    model = calibrate(pack)
    for _, stops in best_stops(model, 0, 1, 0):
        assert {"MEDIUM", *(stop.compound for stop in stops)} != {"MEDIUM"}
    assert best_stops(model, 20, 2, 5, {1})[0][1] == ()
    for lap in range(LAPS - 6, LAPS):
        assert best_stops(model, lap, 1, 30)


def test_strategy_finder_ranks_and_always_shows_the_real_plan(pack):
    found = find_strategies(calibrate(pack), Scenario(driver_id="3", worlds=60))
    points = [row["expected_points"] for row in found["plans"][:8]]
    assert points == sorted(points, reverse=True)
    assert sum(row["recorded"] for row in found["plans"]) == 1
    with pytest.raises(ValueError):
        find_strategies(calibrate(pack), Scenario())


def make_race(key: int, circuit: str, need: float, cautions: int = 0) -> Race:
    pack = make_pack(key)
    rng = np.random.default_rng(key)
    pace = rng.normal(0, 1, 400)
    passed = rng.random(400) < 1 / (1 + np.exp(-(pace - need) / .3))
    ids = [d["driver_id"] for d in pack["drivers"]]
    return Race(key=key, year=2024, circuit=circuit, start=f"2024-01-{key:02d}", model=calibrate(pack), teams={d: f"T{int(d) // 2}" for d in ids},
                names={d: d for d in ids}, grid={d: int(d) for d in ids}, qualifying={d: int(d) * .1 for d in ids},
                finish={d: int(d) for d in ids}, retired={d: False for d in ids}, wet=False,
                counts={"safety_car": cautions, "virtual_safety_car": 0, "red_flag": 0, "penalty": 0},
                passes=np.column_stack([pace, passed]))


def test_learning_separates_circuits_and_falls_back_to_the_average():
    history = [make_race(i, "Easy" if i % 2 else "Hard", .4 if i % 2 else 1.6, cautions=i % 2) for i in range(1, 9)]
    easy, hard, unseen = (learn_passing(history, circuit)[0] for circuit in ("Easy", "Hard", "New"))
    assert easy == pytest.approx(.4, abs=.2) and hard == pytest.approx(1.6, abs=.3) and easy < unseen < hard
    assert learn_rules(history, "Easy").safety_car_per_race > learn_rules(history, "New").safety_car_per_race > learn_rules(history, "Hard").safety_car_per_race
    assert learn_rules(history, "New").source == "learned" != GENERIC.source
    evidence = learn_tyres(history, "Easy")[1]
    assert evidence["MEDIUM"]["wear_low"] <= evidence["MEDIUM"]["wear_s_per_lap"] <= evidence["MEDIUM"]["wear_high"]


def test_forecast_features_ignore_the_race_result():
    history = [make_race(i, "Easy", .4) for i in range(1, 5)]
    race = make_race(9, "Easy", .4)
    before = features(history, race)[1]
    race.finish = {d: CARS + 1 - place for d, place in race.finish.items()}
    race.model.driver_s = race.model.driver_s[::-1].copy()
    np.testing.assert_array_equal(features(history, race)[1], before)
    baseline = grid_odds(history, CARS)
    assert baseline["win"][0] > .6 and baseline["win"][-1] < .05
