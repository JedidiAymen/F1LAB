"""Win odds lap by lap, tested across past races and published for the replay races.

Every value uses laps up to that point, parameters from earlier races and that
weekend's qualifying. ``evaluate`` compares against what the running order
alone would say.

Command: ``python -m f1_racelab.ml.forecast.live``.
"""
from __future__ import annotations

import gzip
import json
from collections.abc import Sequence
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict

import numpy as np

from f1_racelab.ml.forecast.corpus import ROOT, Race, load, race_pack
from f1_racelab.ml.forecast.fetch import known_sessions
from f1_racelab.ml.forecast.forecast import features, fit_pace
from f1_racelab.ml.forecast.learn import learn_pit_loss, learn_rules, learn_tyres
from f1_racelab.session.catalog import SESSIONS
from f1_racelab.strategy.models import TyreCompoundModel
from f1_racelab.strategy.race_engine import CircuitAssumptions
from f1_racelab.strategy.race_state import FIRST_LAP, odds_after

LIVE = ROOT / "live"
KNOWLEDGE = ROOT / "knowledge"
STAGES = (.25, .5, .75)


def knowledge(races: Sequence[Race], at: int) -> dict:
    """Everything learned before race ``at``, as keyword arguments for ``situation``."""
    history, race = races[:at], races[at]
    if len(history) < 8:  # Too little history to learn from: fall back to generic values and no pace prior.
        return {}
    pace = fit_pace([(past, *features(races[:i], past)) for i, past in enumerate(history) if i >= 3])
    ids, table = features(history, race)
    predicted = pace.predict(table)
    predicted -= np.median(predicted)
    return {"rules": learn_rules(history, race.circuit), "tyres": learn_tyres(history, race.circuit)[0],
            "pit_loss_s": learn_pit_loss(history, race.circuit),
            "driver_pct": {d: float(p) for d, p in zip(ids, predicted, strict=True)}}


def save_knowledge(slug: str, learned: dict, races: int) -> None:
    KNOWLEDGE.mkdir(parents=True, exist_ok=True)
    (KNOWLEDGE / f"{slug}.json").write_text(json.dumps({
        "schema_version": 1, "slug": slug, "history_races": races, "rules": asdict(learned["rules"]),
        "tyres": {name: model.model_dump() for name, model in learned["tyres"].items()},
        "tyre_evidence": learned["tyre_evidence"], "pit_loss_s": learned["pit_loss_s"], "driver_pct": learned["driver_pct"]}))


def read_knowledge(slug: str) -> dict:
    """Published parameters for ``situation``, or nothing when they have not been built."""
    try:
        raw = json.loads((KNOWLEDGE / f"{slug}.json").read_bytes())
        return {"rules": CircuitAssumptions(**raw["rules"]), "pit_loss_s": raw["pit_loss_s"], "driver_pct": raw["driver_pct"],
                "tyres": {name: TyreCompoundModel(**model) for name, model in raw["tyres"].items()}}
    except (OSError, ValueError, KeyError, TypeError):
        return {}


def tyre_evidence(slug: str) -> dict | None:
    """Tyre wear with its spread between earlier races."""
    try:
        return json.loads((KNOWLEDGE / f"{slug}.json").read_bytes())["tyre_evidence"]
    except (OSError, ValueError, KeyError):
        return None


def _positions(pack: dict, lap: int) -> list[str]:
    rows = sorted((e["session_time_seconds"], e["payload"]["driver_id"]) for e in pack["events"]
                  if e["type"] == "lap" and e["payload"]["lap_number"] == lap)
    return [driver for _, driver in rows]


def _stages(args: tuple[list[Race], int, dict]) -> list[dict]:
    races, at, session = args
    race = races[at]
    learned = knowledge(races, at)
    pack = race_pack(session, race.grid)
    out = []
    for stage in STAGES:
        lap = max(FIRST_LAP, round(race.model.laps * stage))
        try:
            model, _, worlds = odds_after(pack, lap, race.model.laps, **learned)
        except ValueError:
            continue  # Too few clean laps so far, such as after an early red flag.
        order = _positions(pack, lap)
        for d, driver in enumerate(model.driver_ids):
            if driver in race.finish and driver in order:
                out.append({"race": race.key, "stage": stage, "position": order.index(driver) + 1,
                            "win": float((worlds.finish[:, d] == 1).mean()), "podium": float((worlds.finish[:, d] <= 3).mean()),
                            "finish": race.finish[driver]})
    return out


def evaluate(races: list[Race], first: int, last: int) -> dict:
    sessions = {row["session_key"]: row for row in known_sessions()}
    with ProcessPoolExecutor(max_workers=6) as pool:
        groups = list(pool.map(_stages, [(races[:at + 1], at, sessions[races[at].key]) for at in range(first, last)]))
    out: dict = {"races": len(groups)}
    rng = np.random.default_rng(42)
    for stage in STAGES:
        for name, place in (("win", 1), ("podium", 3)):
            ours, base = [], []
            for number, group in enumerate(groups):
                rows = [r for r in group if r["stage"] == stage]
                others = [r for j, g in enumerate(groups) if j < number for r in g if r["stage"] == stage]
                if not rows or len(others) < 200:
                    continue
                y = np.array([r["finish"] <= place for r in rows], float)
                p = np.array([r[name] for r in rows])
                # Baseline: how often cars in this position at this stage got the result in earlier races.
                q = np.array([(sum(o["finish"] <= place for o in others if o["position"] == r["position"]) + place / 20)
                              / (sum(o["position"] == r["position"] for o in others) + 1) for r in rows])
                ours.append(((p - y) ** 2).mean())
                base.append(((q - y) ** 2).mean())
            change = np.array(ours) - np.array(base)
            picks = rng.integers(0, len(change), (4000, len(change)))
            out[f"{name}_{int(stage * 100)}"] = {
                "races": len(change), "brier": round(float(np.mean(ours)), 4), "brier_position": round(float(np.mean(base)), 4),
                "change_ci95": np.round(np.percentile(change[picks].mean(1), [2.5, 97.5]), 4).tolist()}
    return out


def _publish(args: tuple[list[Race], str]) -> str:
    races, slug = args
    spec = SESSIONS[slug]
    at = next(i for i, race in enumerate(races) if race.key == spec.session_key)
    learned = knowledge(races, at)
    if learned:
        save_knowledge(slug, {**learned, "tyre_evidence": learn_tyres(races[:at], races[at].circuit)[1]}, at)
    with gzip.open(spec.pack_path, "rt") as stream:
        pack = json.load(stream)
    total = max(e["payload"]["lap_number"] for e in pack["events"] if e["type"] == "lap")
    laps = []
    for lap in range(FIRST_LAP, total):
        try:
            model, _, worlds = odds_after(pack, lap, total, worlds=500, **learned)
        except ValueError:
            continue
        leader = min(e["session_time_seconds"] for e in pack["events"] if e["type"] == "lap" and e["payload"]["lap_number"] == lap)
        win, podium = (worlds.finish == 1).mean(0), (worlds.finish <= 3).mean(0)
        laps.append({"lap": lap, "seconds": leader, "win": {d: round(float(p), 3) for d, p in zip(model.driver_ids, win, strict=True) if p},
                     "podium": {d: round(float(p), 3) for d, p in zip(model.driver_ids, podium, strict=True) if p}})
    LIVE.mkdir(parents=True, exist_ok=True)
    (LIVE / f"{slug}.json").write_text(json.dumps({"schema_version": 1, "slug": slug, "estimation": "simulated",
                                                   "history_races": at if learned else 0, "laps": laps}))
    return f"{slug}: {len(laps)} laps, learned from {at} earlier races"


def main() -> None:
    races = load()
    with ProcessPoolExecutor(max_workers=3) as pool:
        for line in pool.map(_publish, [(races, slug) for slug in SESSIONS if any(r.key == SESSIONS[slug].session_key for r in races)]):
            print(line)


if __name__ == "__main__":
    main()
