"""Simulator parameters learned from past races, shrunk towards the all-circuit average."""
from __future__ import annotations

from collections.abc import Callable, Sequence

import numpy as np
from sklearn.linear_model import LogisticRegression

from f1_racelab.ml.forecast.corpus import Race
from f1_racelab.strategy.models import Compound, TyreCompoundModel
from f1_racelab.strategy.race_engine import (
    COMPOUNDS,
    GENERIC_COMPOUNDS,
    GENERIC_PIT_LOSS_S,
    MIN_COMPOUND_LAPS,
    CircuitAssumptions,
)

CIRCUIT_WEIGHT = 4.0  # Races' worth of belief in the all-circuit average.


def _rate(history: Sequence[Race], circuit: str, happened: Callable[[Race], float], weight: float = CIRCUIT_WEIGHT) -> float:
    overall = (sum(happened(r) for r in history) + .5) / (len(history) + 1)
    here = [happened(r) for r in history if r.circuit == circuit]
    return float((sum(here) + weight * overall) / (len(here) + weight))


def learn_passing(history: Sequence[Race], circuit: str) -> tuple[float, float]:
    """Pace advantage needed for a 50% pass chance in one lap, and the logistic scale."""
    races = [r for r in history if len(r.passes)]
    circuits = sorted({r.circuit for r in races} | {circuit})
    rows = np.concatenate([r.passes for r in races])
    where = np.concatenate([np.full(len(r.passes), circuits.index(r.circuit)) for r in races])
    design = np.column_stack([np.clip(rows[:, 0], -4, 4), np.eye(len(circuits))[where]])
    fit = LogisticRegression(C=1.0, max_iter=500).fit(design, rows[:, 1])
    slope = max(float(fit.coef_[0, 0]), .05)
    base = float(fit.intercept_[0] + fit.coef_[0, 1 + circuits.index(circuit)])
    return -base / slope, 1 / slope


def learn_rules(history: Sequence[Race], circuit: str) -> CircuitAssumptions:
    advantage, scale = learn_passing(history, circuit)
    return CircuitAssumptions(
        pass_advantage_s=round(advantage, 3), pass_scale_s=round(scale, 3),
        safety_car_per_race=round(min(.95, _rate(history, circuit, lambda r: r.counts["safety_car"] > 0)), 3),
        virtual_safety_car_per_race=round(min(.95, _rate(history, circuit, lambda r: r.counts["virtual_safety_car"] > 0)), 3),
        red_flag_per_race=round(_rate(history, circuit, lambda r: r.counts["red_flag"] > 0), 3),
        retirement_per_race=round(_rate(history, circuit, lambda r: sum(r.retired.values()) / max(1, len(r.retired))), 3),
        penalty_per_car=round(_rate(history, circuit, lambda r: min(1., r.counts["penalty"] / max(1, len(r.finish)))), 3),
        source="learned")


def learn_tyres(history: Sequence[Race], circuit: str) -> tuple[dict[Compound, TyreCompoundModel], dict[str, dict]]:
    """Compound pace and wear with the spread between races, which is the honest uncertainty for a new race."""
    priors: dict[Compound, TyreCompoundModel] = {}
    summary: dict[str, dict] = {}
    for k, compound in enumerate(COMPOUNDS):
        seen = [(r, float(r.model.compound_s[k] - r.model.compound_s[1]), float(r.model.wear_s[k])) for r in history
                if r.model.diagnostics["compound_laps"].get(compound, 0) >= MIN_COMPOUND_LAPS
                and (k == 1 or k > 2 or r.model.diagnostics["compound_laps"].get("MEDIUM", 0) >= MIN_COMPOUND_LAPS)]
        generic = GENERIC_COMPOUNDS[compound]
        if len(seen) < 3:
            priors[compound] = generic
            continue
        pace, wear = np.array([s[1] for s in seen]), np.array([s[2] for s in seen])
        here = np.array([s[0].circuit == circuit for s in seen])
        offset = (pace[here].sum() + CIRCUIT_WEIGHT * np.median(pace)) / (here.sum() + CIRCUIT_WEIGHT)
        slope = (wear[here].sum() + CIRCUIT_WEIGHT * wear.mean()) / (here.sum() + CIRCUIT_WEIGHT)
        priors[compound] = generic.model_copy(update={"lap_time_offset_s": float(offset),
                                                      "linear_s_per_lap": float(slope)})
        low, high = np.percentile(wear, [10, 90])
        summary[compound] = {"races": len(seen), "races_here": int(here.sum()), "pace_s": round(float(offset), 3),
                             "wear_s_per_lap": round(float(slope), 4), "wear_low": round(float(low), 4),
                             "wear_high": round(float(high), 4)}
    return priors, summary


def learn_pit_loss(history: Sequence[Race], circuit: str) -> float:
    measured = [(r.circuit, r.model.pit_loss_s) for r in history if r.model.pit_loss_source == "measured"]
    if not measured:
        return GENERIC_PIT_LOSS_S
    here = [loss for name, loss in measured if name == circuit]
    return float((sum(here) + np.median([loss for _, loss in measured])) / (len(here) + 1))


def evaluate(races: Sequence[Race], first: int, last: int) -> dict:
    """Walk-forward checks of the learned pieces: passing odds, and how often tyre wear falls in its stated range."""
    ours, constant, inside, wear_error, wear_generic = [], [], [], [], []
    for at in range(first, last):
        history, race = races[:at], races[at]
        if len(race.passes):
            advantage, scale = learn_passing(history, race.circuit)
            p = 1 / (1 + np.exp(-(np.clip(race.passes[:, 0], -4, 4) - advantage) / scale))
            base = np.mean(np.concatenate([r.passes[:, 1] for r in history if len(r.passes)]))
            ours.append(np.mean((p - race.passes[:, 1]) ** 2))
            constant.append(np.mean((base - race.passes[:, 1]) ** 2))
        priors, evidence = learn_tyres(history, race.circuit)
        for k, compound in enumerate(COMPOUNDS[:3]):
            if compound in evidence and race.model.diagnostics["compound_laps"].get(compound, 0) >= MIN_COMPOUND_LAPS:
                wear = float(race.model.wear_s[k])
                inside.append(evidence[compound]["wear_low"] <= wear <= evidence[compound]["wear_high"])
                wear_error.append(abs(wear - priors[compound].linear_s_per_lap))
                wear_generic.append(abs(wear - GENERIC_COMPOUNDS[compound].linear_s_per_lap))
    change = np.array(ours) - np.array(constant)
    picks = np.random.default_rng(42).integers(0, len(change), (4000, len(change)))
    return {"races": len(change), "pass_brier": round(float(np.mean(ours)), 4), "pass_brier_constant": round(float(np.mean(constant)), 4),
            "pass_change_ci95": np.round(np.percentile(change[picks].mean(1), [2.5, 97.5]), 4).tolist(),
            "wear_range_coverage": round(float(np.mean(inside)), 3), "wear_range_target": 0.8, "wear_cases": len(inside),
            "wear_mae": round(float(np.mean(wear_error)), 4), "wear_mae_generic": round(float(np.mean(wear_generic)), 4)}
