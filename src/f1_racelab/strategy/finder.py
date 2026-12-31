"""Search tyre plans for one driver against the full simulated grid."""
from __future__ import annotations

import numpy as np

from f1_racelab.strategy.planner import best_stops
from f1_racelab.strategy.race_engine import (
    COMPOUNDS,
    POINTS,
    RaceModel,
    Scenario,
    TyrePlan,
    run_worlds,
)

SHOWN = 8
SHIFTS = (-6, -3, 0, 3, 6)


def candidates(model: RaceModel) -> list[TyrePlan]:
    """The quickest free-air plan for each start tyre and stop count, plus earlier and later versions."""
    plans: dict[str, TyrePlan] = {}
    for compound in model.available:
        for _, stops in best_stops(model, 0, COMPOUNDS.index(compound), 0)[:3]:
            for shift in SHIFTS if stops else (0,):
                moved = tuple(stop.model_copy(update={"lap": stop.lap + shift}) for stop in stops)
                if all(1 <= stop.lap < model.laps for stop in moved):
                    plan = TyrePlan(start=compound, stops=moved)
                    plans[plan.model_dump_json()] = plan
    return list(plans.values())


def find_strategies(model: RaceModel, scenario: Scenario) -> dict:
    """Rank plans by expected points. All plans face the same simulated luck."""
    if scenario.driver_id not in model.driver_ids:
        raise ValueError("Choose a driver first")
    d = model.driver_ids.index(scenario.driver_id)
    recorded = model.plans[d]
    rows: list[dict] = []
    for plan in [recorded, *(p for p in candidates(model) if p != recorded)]:
        run = scenario.model_copy(update={"plan": plan, "worlds": min(scenario.worlds, 300)})
        finish = run_worlds(model, run).finish[:, d]
        rows.append({"plan": plan.model_dump(mode="json"), "recorded": plan == recorded,
                     "expected_points": round(float(POINTS[finish - 1].mean()), 2), "expected_position": round(float(finish.mean()), 2),
                     "win": float((finish == 1).mean()), "podium": float((finish <= 3).mean()),
                     "good_day": int(np.percentile(finish, 10)), "bad_day": int(np.percentile(finish, 90))})
    rows.sort(key=lambda row: (-row["expected_points"], row["expected_position"]))
    shown = rows[:SHOWN] + [row for row in rows[SHOWN:] if row["recorded"]]
    return {"driver_id": scenario.driver_id, "searched": len(rows), "plans": shown}
