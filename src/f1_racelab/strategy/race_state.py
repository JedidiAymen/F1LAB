"""A race as it was known at the end of a lap, ready to simulate forward.

The pace model is fitted to laps up to that point only. Later laps, stops and
retirements are not read, so odds and decisions carry no hindsight.
"""
from __future__ import annotations

import numpy as np

from f1_racelab.strategy.models import Compound, TyreCompoundModel
from f1_racelab.strategy.planner import best_stops
from f1_racelab.strategy.race_engine import (
    COMPOUNDS,
    CircuitAssumptions,
    RaceModel,
    RaceStart,
    RaceWorlds,
    Scenario,
    TyrePlan,
    calibrate,
    run_worlds,
)

FIRST_LAP = 8


def pack_as_of(pack: dict, lap: int) -> dict:
    events = []
    for event in pack["events"]:
        payload = event["payload"]
        if event["type"] == "lap" and payload["lap_number"] <= lap or event["type"] == "stint" and payload["lap_start"] <= lap + 1:
            events.append(event)
    # Only the starting order is needed, and it is fixed before the race.
    seen = set()
    for event in pack["events"]:
        if event["type"] == "position" and event["payload"]["driver_id"] not in seen:
            seen.add(event["payload"]["driver_id"])
            events.append(event)
    return {**pack, "events": events}


def situation(pack: dict, lap: int, total_laps: int, *, rules: CircuitAssumptions | None = None,
              tyres: dict[Compound, TyreCompoundModel] | None = None, pit_loss_s: float | None = None,
              driver_pct: dict[str, float] | None = None) -> tuple[RaceModel, RaceStart, list[set[int]]]:
    """Pace model, current state and the compounds each car has already raced."""
    known = pack_as_of(pack, lap)
    model = calibrate(known, assumptions=rules, compound_priors=tyres, driver_prior_pct=driver_pct)
    n = len(model.driver_ids)
    recent = float(np.median(model.condition[max(2, lap - 5):lap + 1]))
    model.condition = np.concatenate([model.condition[:lap + 1], np.full(total_laps - lap, recent)])
    model.laps = total_laps
    if model.pit_loss_source != "measured" and pit_loss_s:
        model.pit_loss_s, model.pit_loss_source = pit_loss_s, "learned"
    index = {driver: i for i, driver in enumerate(model.driver_ids)}
    done = np.zeros((n, lap + 1))
    for event in known["events"]:
        if event["type"] == "lap":
            done[index[event["payload"]["driver_id"]], event["payload"]["lap_number"]] = event["session_time_seconds"]
    clock, alive = np.zeros(n), np.zeros(n, bool)
    for d in range(n):
        timed = np.flatnonzero(done[d])
        # One untimed lap is a data gap. More means the car has stopped.
        if len(timed) and timed[-1] >= lap - 1:
            alive[d] = True
            clock[d] = done[d, timed[-1]] + (lap - timed[-1]) * (recent + model.driver_s[d])
    tyre, age = np.full(n, -1), np.zeros(n)
    used: list[set[int]] = [set() for _ in range(n)]
    for event in sorted((e for e in known["events"] if e["type"] == "stint"), key=lambda e: e["payload"]["lap_start"]):
        stint = event["payload"]
        if stint["driver_id"] not in index or stint["compound"] not in COMPOUNDS:
            continue
        d = index[stint["driver_id"]]
        tyre[d] = COMPOUNDS.index(stint["compound"])
        age[d] = max(0, lap + 1 - stint["lap_start"] + (stint["tyre_age_at_start"] or 0))
        used[d].add(int(tyre[d]))
        if stint["lap_start"] == lap + 1 and lap > 0:
            # The car is in the pits now. The part of the stop after the line is still to come.
            clock[d] += (1 - model.in_lap_share) * model.pit_loss_s
    clock -= clock[alive].min()
    # A missing tyre record means the tyre most of the field is on, never a dry tyre in the rain.
    unknown = tyre < 0
    common = int(np.bincount(tyre[~unknown]).argmax()) if (~unknown).any() else 1
    tyre[unknown], age[unknown] = common, lap
    for car in np.flatnonzero(unknown):
        used[int(car)].add(common)
    dry = [c for c in COMPOUNDS[:3]]
    model.available = [c for c in COMPOUNDS if c in model.available or c in dry]
    return model, RaceStart(lap, clock, tyre, age, alive), used


def expected_plans(model: RaceModel, start: RaceStart, used: list[set[int]]) -> list[TyrePlan]:
    """Every running car takes its quickest modelled way home from here."""
    plans = []
    for d in range(len(model.driver_ids)):
        stops = best_stops(model, start.lap, int(start.tyre[d]), float(start.age[d]), used[d], max_stops=2)[0][1] if start.alive[d] else ()
        plans.append(TyrePlan(start=COMPOUNDS[int(start.tyre[d])], stops=stops))
    return plans


def odds_after(pack: dict, lap: int, total_laps: int, worlds: int = 300, seed: int = 7, **learned) -> tuple[RaceModel, RaceStart, RaceWorlds]:
    model, start, used = situation(pack, lap, total_laps, **learned)
    model.plans = expected_plans(model, start, used)
    return model, start, run_worlds(model, Scenario(worlds=worlds, seed=seed), start)
