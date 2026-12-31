"""Pre-race forecast: predicted pace with uncertainty, pushed through the race simulator.

Every forecast uses only races that finished before it, plus that weekend's
qualifying and grid. ``evaluate`` walks forward through the corpus and keeps
the most recent races aside as a final test.

Command: ``python -m f1_racelab.ml.forecast.forecast``.
"""
from __future__ import annotations

import argparse
import json
from collections.abc import Sequence
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass

import numpy as np

from f1_racelab.ml.forecast.corpus import ROOT, Race, load
from f1_racelab.ml.forecast.learn import evaluate as evaluate_learned
from f1_racelab.ml.forecast.learn import learn_pit_loss, learn_rules, learn_tyres
from f1_racelab.strategy.planner import best_stops
from f1_racelab.strategy.race_engine import (
    COMPOUNDS,
    RaceModel,
    RaceWorlds,
    Scenario,
    Stop,
    TyrePlan,
    run_worlds,
)

WARM_UP_RACES = 20
REPORT = ROOT / "report.json"
FINAL_TEST_RACES = 5
FEATURES = ("qualifying_gap", "grid", "driver_form", "team_form", "last_race")
EVENTS = {"win": 1, "podium": 3, "points": 10}


def race_pace(race: Race) -> dict[str, float]:
    """Fitted race pace relative to the field, in percent of a lap. Negative is faster."""
    lap = float(np.median(race.model.condition[2:]))
    return {d: float(np.clip(v / lap * 100, -3, 4)) for d, v in zip(race.model.driver_ids, race.model.driver_s, strict=True)}


def features(history: Sequence[Race], race: Race) -> tuple[list[str], np.ndarray]:
    """As-of features. ``history`` must hold only races before ``race``."""
    recent = [(race_pace(past), past.teams, .35 if past.wet else 1.0) for past in history[-24:]]
    gaps = [g for g in race.qualifying.values()]
    slowest = float(np.percentile(gaps, 90)) if gaps else 2.0
    ids = sorted(race.finish, key=lambda d: race.grid[d])
    rows = []
    for driver in ids:
        team = race.teams.get(driver, "")
        own = own_weight = squad = squad_weight = 0.0
        last = None
        for back, (pace, teams, dry) in enumerate(reversed(recent)):
            weight = .82 ** back * dry
            if driver in pace:
                own, own_weight = own + weight * pace[driver], own_weight + weight
                last = pace[driver] if last is None else last
            for mate, value in pace.items():
                if team and teams.get(mate) == team:
                    squad, squad_weight = squad + weight * value, squad_weight + weight
        team_form = squad / (squad_weight + .5)
        driver_form = (own + .5 * team_form) / (own_weight + .5)
        rows.append([min(race.qualifying.get(driver, slowest), 3.0), race.grid[driver], driver_form, team_form,
                     last if last is not None else driver_form])
    return ids, np.array(rows, float)


@dataclass
class PaceModel:
    mean: np.ndarray
    scale: np.ndarray
    weights: np.ndarray
    sigma: float

    def predict(self, rows: np.ndarray) -> np.ndarray:
        return np.column_stack([np.ones(len(rows)), (rows - self.mean) / self.scale]) @ self.weights


def fit_pace(tables: Sequence[tuple[Race, list[str], np.ndarray]], *, penalty: float = 20.0) -> PaceModel:
    rows, target, weight, group = [], [], [], []
    for number, (race, ids, table) in enumerate(tables):
        pace = race_pace(race)
        for driver, values in zip(ids, table, strict=True):
            if driver in pace:
                rows.append(values)
                target.append(pace[driver])
                weight.append(.35 if race.wet else 1.0)
                group.append(number)
    x, y, w = np.array(rows), np.array(target), np.array(weight)
    mean, scale = x.mean(0), x.std(0) + 1e-9
    design = np.column_stack([np.ones(len(x)), (x - mean) / scale])
    ridge = np.diag([0.0] + [penalty] * x.shape[1])
    weights = np.linalg.solve(design.T @ (design * w[:, None]) + ridge, design.T @ (y * w))
    error = y - design @ weights
    return PaceModel(mean, scale, weights, float(np.sqrt(np.average(error ** 2, weights=w))))


def race_forecast(history: Sequence[Race], race: Race, pace: PaceModel, rows: tuple[list[str], np.ndarray],
                  worlds: int = 1000) -> tuple[RaceModel, RaceWorlds]:
    """Simulate a race that has not happened yet. Only its entry list, grid, qualifying and distance are read."""
    ids, table = rows
    predicted = pace.predict(table)
    laps = race.model.laps
    earlier = [r for r in history if r.circuit == race.circuit]
    lap_s = float(np.median((earlier[-1] if earlier else history[-1]).model.condition[2:]))
    tyres, _ = learn_tyres(history, race.circuit)
    dry = [name for name in COMPOUNDS[:3]]
    model = RaceModel(
        slug=f"race-{race.key}", laps=laps, driver_ids=ids, grid=np.arange(1, len(ids) + 1),
        condition=np.full(laps + 1, lap_s), driver_s=(predicted - np.median(predicted)) / 100 * lap_s,
        sigma_s=np.full(len(ids), float(np.median([np.median(r.model.sigma_s) for r in history[-20:]]))),
        compound_s=np.array([tyres[c].lap_time_offset_s for c in COMPOUNDS]),
        wear_s=np.array([tyres[c].linear_s_per_lap for c in COMPOUNDS]),
        dirty_air_s=float(np.median([r.model.dirty_air_s for r in history])),
        pit_loss_s=learn_pit_loss(history, race.circuit), pit_loss_source="learned",
        plans=[TyrePlan(start="MEDIUM")] * len(ids), available=dry, assumptions=learn_rules(history, race.circuit),
        form_sd_s=np.full(len(ids), pace.sigma / 100 * lap_s))
    model.plans = likely_plans(model)
    return model, run_worlds(model, Scenario(worlds=worlds, seed=race.key % 100_000))


def likely_plans(model: RaceModel) -> list[TyrePlan]:
    """The two quickest free-air plans. Cars outside the top ten split between them, with staggered stops."""
    options = []
    for start in (1, 2, 0):
        if COMPOUNDS[start] in model.available:
            seconds, stops = best_stops(model, 0, start, 0)[0]
            options.append((seconds, TyrePlan(start=COMPOUNDS[start], stops=stops)))
    options.sort(key=lambda item: item[0])
    plans = []
    for place in range(len(model.driver_ids)):
        plan = options[1 if place >= 10 and place % 2 and len(options) > 1 else 0][1]
        shift = place % 5 - 2
        stops = tuple(Stop(lap=min(model.laps - 1, max(1, stop.lap + shift)), compound=stop.compound) for stop in plan.stops)
        plans.append(replace_stops(plan, stops))
    return plans


def replace_stops(plan: TyrePlan, stops: tuple[Stop, ...]) -> TyrePlan:
    return TyrePlan(start=plan.start, stops=stops) if len({stop.lap for stop in stops}) == len(stops) else plan


def event_odds(finish: np.ndarray) -> dict[str, np.ndarray]:
    return {name: (finish <= place).mean(0) for name, place in EVENTS.items()}


def grid_odds(history: Sequence[Race], cars: int) -> dict[str, np.ndarray]:
    """Baseline: how often each grid slot led to the result in earlier races, smoothed across neighbours."""
    slots = np.array([[race.grid[d], place] for race in history for d, place in race.finish.items()], float)
    out = {}
    for name, place in EVENTS.items():
        near = np.exp(-.5 * ((slots[:, 0][None] - np.arange(1, cars + 1)[:, None]) / .7) ** 2)
        out[name] = (near @ (slots[:, 1] <= place) + .5 * place / cars) / (near.sum(1) + .5)
    return out


def _score(probability: np.ndarray, outcome: np.ndarray) -> tuple[float, float]:
    p = np.clip(probability, .002, .998)
    return float(((probability - outcome) ** 2).mean()), float(-(outcome * np.log(p) + (1 - outcome) * np.log(1 - p)).mean())


def _one(args: tuple[list[Race], int]) -> dict:
    races, at = args
    history, race = races[:at], races[at]
    tables = [(past, *features(races[:i], past)) for i, past in enumerate(history) if i >= 6]
    pace = fit_pace(tables)
    rows = features(history, race)
    model, worlds = race_forecast(history, race, pace, rows)
    ids, table = rows
    finish = np.array([race.finish[d] for d in ids])
    simulated, baseline = event_odds(worlds.finish), grid_odds(history, len(ids))
    actual = race_pace(race)
    truth = np.array([actual.get(d, np.nan) for d in ids])
    predicted = pace.predict(table)
    keep = np.isfinite(truth)
    expected = worlds.finish.mean(0)
    record = {"key": race.key, "year": race.year, "circuit": race.circuit, "wet": race.wet, "start": race.start,
              "pace_mae": float(np.abs(predicted - truth)[keep].mean()),
              "pace_mae_zero": float(np.abs(truth[keep] - np.median(truth[keep])).mean()),
              "order_mae": float(np.abs(np.argsort(np.argsort(expected)) + 1 - finish).mean()),
              "order_mae_grid": float(np.abs(np.arange(1, len(ids) + 1) - finish).mean()),
              "winner_odds": float(simulated["win"][finish == 1].sum()),
              "drivers": [{"driver_id": d, "name": race.names.get(d, d), "team": race.teams.get(d, ""), "grid": race.grid[d],
                           "finish": int(finish[i]), "expected": round(float(expected[i]), 2),
                           "pace_pct": round(float(predicted[i]), 3),
                           **{name: round(float(simulated[name][i]), 4) for name in EVENTS},
                           **{f"{name}_grid": round(float(baseline[name][i]), 4) for name in EVENTS}} for i, d in enumerate(ids)],
              "rules": model.assumptions.__dict__}
    for name, place in EVENTS.items():
        outcome = (finish <= place).astype(float)
        record[name] = _score(simulated[name], outcome)
        record[f"{name}_grid"] = _score(baseline[name], outcome)
    return record


def summary(records: Sequence[dict]) -> dict:
    """Mean scores with race-level bootstrap intervals. Negative differences favour the forecast."""
    rng = np.random.default_rng(42)
    picks = rng.integers(0, len(records), (4000, len(records)))
    out: dict = {"races": len(records)}
    for name, place in EVENTS.items():
        ours, grid = (np.array([r[key] for r in records]) for key in (name, f"{name}_grid"))
        change = ours - grid
        low, high = np.percentile(change[picks].mean(1), [2.5, 97.5], axis=0)
        out[name] = {"brier": ours[:, 0].mean(), "brier_grid": grid[:, 0].mean(), "brier_change_ci95": [low[0], high[0]],
                     "log_loss": ours[:, 1].mean(), "log_loss_grid": grid[:, 1].mean(), "log_loss_change_ci95": [low[1], high[1]]}
        p = np.array([d[name] for r in records for d in r["drivers"]])
        y = np.array([d["finish"] <= place for r in records for d in r["drivers"]], float)
        bins = np.digitize(p, [.05, .15, .3, .5, .7, .85])
        out[name]["calibration"] = [{"predicted": round(float(p[bins == b].mean()), 3), "happened": round(float(y[bins == b].mean()), 3),
                                     "count": int((bins == b).sum())} for b in range(7) if (bins == b).any()]
    for name in ("order_mae", "order_mae_grid", "pace_mae", "pace_mae_zero"):
        out[name] = float(np.mean([r[name] for r in records]))
    return json.loads(json.dumps(out, default=float), parse_float=lambda v: round(float(v), 4))


def walk_forward(races: list[Race], first: int, last: int) -> list[dict]:
    with ProcessPoolExecutor(max_workers=6) as pool:
        return list(pool.map(_one, [(races[:at + 1], at) for at in range(first, last)]))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--final", action="store_true", help="also score the races kept aside; run once, after all choices are made")
    args = parser.parse_args()
    races = load()
    split = len(races) - FINAL_TEST_RACES
    development = walk_forward(races, WARM_UP_RACES, split)
    report: dict = {"schema_version": 1, "development": summary(development), "races": development}
    if args.final:
        final = walk_forward(races, split, len(races))
        report |= {"final_test": summary(final), "races": development + final, "final_keys": [r["key"] for r in final]}
    # Imported here because the live module builds on this one.
    from f1_racelab.ml.forecast.live import evaluate as evaluate_live

    report |= {"learned": evaluate_learned(races, WARM_UP_RACES, split), "live": evaluate_live(races, WARM_UP_RACES, split)}
    REPORT.write_text(json.dumps(report))
    print(json.dumps({k: v for k, v in report.items() if k in ("development", "final_test", "learned", "live")}, indent=1))


if __name__ == "__main__":
    main()
