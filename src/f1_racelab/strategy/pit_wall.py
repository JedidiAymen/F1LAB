"""Beat the pit wall: real strategy decisions, replayed as questions with simulated answers."""
from __future__ import annotations

import hashlib
from collections import defaultdict
from dataclasses import dataclass
from itertools import pairwise

import numpy as np

from f1_racelab.strategy.planner import DRY, best_stops
from f1_racelab.strategy.race_engine import (
    COMPOUNDS,
    POINTS,
    Scenario,
    Stop,
    TyrePlan,
    run_worlds,
)
from f1_racelab.strategy.race_state import FIRST_LAP, expected_plans, situation

QUESTIONS = 6
LOOK_BACK = 5
# Points alone cannot separate cars outside the top ten, so finishing place breaks ties.
PLACE_VALUE = 0.25
LOSS_SCALE = 5.0  # Expected points given away that cut a score to 37.


@dataclass(frozen=True)
class Decision:
    id: str
    driver_id: str
    lap: int  # The call is made for the end of the next lap.
    position: int
    team_pitted: bool
    team_lap: int
    team_compound: str


def _stints(pack: dict) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = defaultdict(list)
    for event in pack["events"]:
        if event["type"] == "stint" and event["payload"]["compound"] in COMPOUNDS:
            out[event["payload"]["driver_id"]].append(event["payload"])
    for rows in out.values():
        rows.sort(key=lambda row: row["lap_start"])
    return out


def _order(pack: dict, lap: int) -> list[str]:
    rows = [(e["session_time_seconds"], e["payload"]["driver_id"]) for e in pack["events"]
            if e["type"] == "lap" and e["payload"]["lap_number"] == lap]
    return [driver for _, driver in sorted(rows)]


def decisions(pack: dict, total_laps: int, count: int = QUESTIONS) -> list[Decision]:
    """Questions built around real stops. About half are asked early, so stopping is not always the team's answer."""
    found = []
    for driver, rows in _stints(pack).items():
        for before, after in pairwise(rows):
            real = after["lap_start"] - 1
            if (before["compound"] in DRY) != (after["compound"] in DRY) or not FIRST_LAP + 2 <= real <= total_laps - 4:
                continue
            key = hashlib.sha256(f"{pack['slug']}:{driver}:{real}".encode()).hexdigest()
            early = int(key[:2], 16) % 2 == 1 and real - LOOK_BACK - 1 >= max(FIRST_LAP, before["lap_start"] + 4)
            lap = real - 1 - (LOOK_BACK if early else 0)
            order = _order(pack, lap)
            if driver in order[:10]:
                found.append(Decision(f"{driver}-{lap}", driver, lap, order.index(driver) + 1, not early, real, after["compound"]))
    # Front-running cars first, then spread through the race with one question per driver.
    chosen: dict[str, Decision] = {}
    for item in sorted(found, key=lambda d: (d.position, d.lap)):
        chosen.setdefault(item.driver_id, item)
    return sorted(list(chosen.values())[:count], key=lambda d: d.lap)


def question(pack: dict, decision: Decision, total_laps: int, **learned) -> dict:
    """What the pit wall could see at that moment. Contains nothing about what happened next."""
    model, start, _ = situation(pack, decision.lap, total_laps, **learned)
    order = sorted((int(d) for d in np.flatnonzero(start.alive)), key=lambda d: start.clock[d])
    me = model.driver_ids.index(decision.driver_id)
    place = order.index(me)
    def car(d: int) -> dict:
        return {"driver_id": model.driver_ids[d], "position": order.index(d) + 1,
                "gap_s": round(float(start.clock[d] - start.clock[me]), 1),
                "compound": COMPOUNDS[int(start.tyre[d])], "tyre_age": int(start.age[d])}
    behind = [d for d in order if start.clock[d] - start.clock[me] > model.pit_loss_s]
    return {"id": decision.id, "driver_id": decision.driver_id, "lap": decision.lap, "laps": total_laps,
            "position": place + 1, "pit_loss_s": round(model.pit_loss_s, 1),
            "compound": COMPOUNDS[int(start.tyre[me])], "tyre_age": int(start.age[me]),
            "rejoin_position": (order.index(behind[0]) if behind else len(order)),
            "around": [car(int(d)) for d in order[max(0, place - 3):place + 4]],
            "options": ["stay", *(c for c in model.available if (c in DRY) == (COMPOUNDS[int(start.tyre[me])] in DRY))]}


def answer(pack: dict, decision: Decision, total_laps: int, choice: str, worlds: int = 400, **learned) -> dict:
    """Simulate every option with the same luck and score the choice against the best and worst."""
    model, start, used = situation(pack, decision.lap, total_laps, **learned)
    model.plans = expected_plans(model, start, used)
    me = model.driver_ids.index(decision.driver_id)
    tyre = int(start.tyre[me])
    options = question(pack, decision, total_laps, **learned)["options"]
    if choice not in options:
        raise ValueError("That option is not available here")
    now = decision.lap + 1
    outcomes, finishes = [], {}
    for option in options:
        if option == "stay":
            later = best_stops(model, now, tyre, float(start.age[me]) + 1, used[me], max_stops=2)[0][1]
            stops = tuple(stop for stop in later if stop.lap > now)
        else:
            compound = COMPOUNDS.index(option)
            stops = (Stop(lap=now, compound=COMPOUNDS[compound]),
                     *best_stops(model, now, compound, 0, used[me] | {tyre}, max_stops=1)[0][1])
        plan = TyrePlan(start=COMPOUNDS[tyre], stops=stops)
        finish = run_worlds(model, Scenario(driver_id=decision.driver_id, plan=plan, worlds=worlds), start).finish[:, me]
        finishes[option] = POINTS[finish - 1] - PLACE_VALUE * finish
        outcomes.append({"option": option, "stops": [stop.model_dump() for stop in stops],
                         "expected_position": round(float(finish.mean()), 2), "expected_points": round(float(POINTS[finish - 1].mean()), 2),
                         "podium": round(float((finish <= 3).mean()), 3)})
    value = {option: float(v.mean()) for option, v in finishes.items()}
    best = max(value, key=lambda option: value[option])
    def score(option: str) -> int:
        """100 within simulation noise of the best call, falling as expected value is given away."""
        lost = finishes[best] - finishes[option]
        if option == best or lost.mean() <= 1.96 * float(lost.std(ddof=1)) / np.sqrt(worlds):
            return 100
        return round(100 * float(np.exp(-lost.mean() / LOSS_SCALE)))
    team = decision.team_compound if decision.team_pitted else "stay"
    return {"id": decision.id, "choice": choice, "best": best, "team": team, "team_lap": decision.team_lap,
            "team_compound": decision.team_compound, "options": outcomes, "too_close_to_call": choice != best and score(choice) == 100,
            "score": score(choice), "team_score": score(team)}
