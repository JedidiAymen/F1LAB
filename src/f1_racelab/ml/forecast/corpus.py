"""All cached OpenF1 races as calibrated pace models.

Each race becomes the same pack shape the replay uses, then goes through the
simulator's own calibration, so everything learned here is in the engine's
units. Offline only: run ``fetch`` first.

Command: ``python -m f1_racelab.ml.forecast.corpus``.
"""
from __future__ import annotations

import hashlib
import json
import pickle
import re
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime
from itertools import pairwise
from pathlib import Path

import numpy as np

from f1_racelab.data.openf1_qualifying import RAW_ROOT, cache_address
from f1_racelab.ml.forecast.fetch import known_sessions
from f1_racelab.strategy.race_engine import COMPOUNDS, RaceModel, calibrate

ROOT = Path(__file__).resolve().parents[4] / "data/processed/forecast"
CORPUS = ROOT / "corpus.pkl"
PASS_GAP_S = 1.2


@dataclass
class Race:
    key: int
    year: int
    circuit: str
    start: str
    model: RaceModel
    teams: dict[str, str]
    names: dict[str, str]
    grid: dict[str, int]
    qualifying: dict[str, float]  # Best qualifying lap, gap to pole in percent.
    finish: dict[str, int]
    retired: dict[str, bool]
    wet: bool
    counts: dict[str, int]
    passes: np.ndarray = field(default_factory=lambda: np.empty((0, 2)))  # Pace advantage in seconds, passed.


def _cached(endpoint: str, key: int) -> list[dict]:
    path = RAW_ROOT / endpoint / cache_address(endpoint, {"session_key": key})[1]
    return json.loads(path.read_bytes()) if path.exists() else []


def race_pack(session: dict, grid: dict[str, int]) -> dict:
    key = session["session_key"]
    origin = datetime.fromisoformat(session["date_start"])
    def seconds(value: str) -> float:
        return (datetime.fromisoformat(value) - origin).total_seconds()
    events = [{"type": "position", "session_time_seconds": 0.0, "payload": {"driver_id": d, "position": p}}
              for d, p in sorted(grid.items(), key=lambda item: item[1])]
    for row in _cached("stints", key):
        if row.get("lap_start") and row.get("compound"):
            events.append({"type": "stint", "session_time_seconds": 0.0, "payload": {
                "driver_id": str(row["driver_number"]), "lap_start": row["lap_start"], "compound": row["compound"],
                "tyre_age_at_start": row.get("tyre_age_at_start")}})
    raced = set()
    for row in _cached("laps", key):
        if row.get("lap_duration") and row.get("date_start"):
            driver = str(row["driver_number"])
            raced.add(driver)
            events.append({"type": "lap", "session_time_seconds": seconds(row["date_start"]) + row["lap_duration"],
                           "payload": {"driver_id": driver, "lap_number": row["lap_number"],
                                       "lap_duration_seconds": row["lap_duration"]}})
    intervals: dict[str, list] = {}
    for row in _cached("intervals", key):
        gap = row.get("interval")
        if isinstance(gap, (int, float)):
            intervals.setdefault(str(row["driver_number"]), []).append([seconds(row["date"]), None, float(gap)])
    for rows in intervals.values():
        rows.sort(key=lambda item: item[0])
    return {"slug": f"race-{key}", "drivers": [{"driver_id": d} for d in sorted(raced, key=int)],
            "events": events, "intervals": intervals}


def control_counts(messages: list[dict]) -> dict[str, int]:
    """Race-wide incidents. A repeated deployment message within three laps is one event."""
    counts = dict.fromkeys(("safety_car", "virtual_safety_car", "red_flag", "penalty"), 0)
    last: dict[str, int] = {}
    for row in sorted(messages, key=lambda item: item["date"]):
        text = (row.get("message") or "").upper()
        kind = None
        if re.match(r"(VIRTUAL SAFETY CAR|VSC) DEPLOYED", text):
            kind = "virtual_safety_car"
        elif re.match(r"SAFETY CAR DEPLOYED", text):
            kind = "safety_car"
        elif text.startswith("RED FLAG"):
            kind = "red_flag"
        elif re.match(r"FIA STEWARDS: \d+ SECOND TIME PENALTY FOR CAR", text):
            counts["penalty"] += 1
        lap = row.get("lap_number") or 0
        if kind and lap - last.get(kind, -9) > 3:
            counts[kind] += 1
            last[kind] = lap
    return counts


def pass_pairs(pack: dict, model: RaceModel) -> np.ndarray:
    """Close pairs on consecutive green laps: predicted pace advantage of the car behind, and whether it got past."""
    index = {driver: i for i, driver in enumerate(model.driver_ids)}
    line = np.full((len(index), model.laps + 1), np.nan)
    pit = np.zeros((len(index), model.laps + 2), bool)
    tyre = np.zeros((len(index), model.laps + 1), int)
    age = np.zeros((len(index), model.laps + 1))
    for event in pack["events"]:
        if event["type"] == "lap" and event["payload"]["driver_id"] in index:
            line[index[event["payload"]["driver_id"]], event["payload"]["lap_number"]] = event["session_time_seconds"]
    for event in sorted((e for e in pack["events"] if e["type"] == "stint"), key=lambda e: e["payload"]["lap_start"]):
        stint = event["payload"]
        d = index.get(stint["driver_id"])
        if d is None or stint["compound"] not in COMPOUNDS or stint["lap_start"] > model.laps:
            continue
        first = stint["lap_start"]
        tyre[d, first:] = COMPOUNDS.index(stint["compound"])
        age[d, first:] = np.arange(model.laps + 1 - first) + (stint["tyre_age_at_start"] or 0)
        if first > 1:
            pit[d, first - 1:first + 1] = True
    pace = model.driver_s[:, None] + model.compound_s[tyre] + model.wear_s[tyre] * age
    duration = np.diff(line, axis=1, prepend=np.nan)
    with np.errstate(all="ignore"):
        typical = np.nanmedian(np.where(np.isfinite(duration), duration, np.nan), axis=0)
    out = []
    for lap in range(2, model.laps):
        if not np.isfinite(typical[lap + 1]) or typical[lap + 1] > model.condition[lap + 1] * 1.05:
            continue
        cars = [d for d in np.argsort(line[:, lap]) if np.isfinite(line[d, lap])]
        for ahead, behind in pairwise(cars):
            both = np.array([ahead, behind])
            if (line[behind, lap] - line[ahead, lap] > PASS_GAP_S or pit[both, lap].any() or pit[both, lap + 1].any()
                    or not np.isfinite(line[both, lap + 1]).all()
                    or (duration[both, lap + 1] > model.condition[lap + 1] * 1.06).any()):
                continue
            out.append((pace[ahead, lap + 1] - pace[behind, lap + 1], float(line[behind, lap + 1] < line[ahead, lap + 1])))
    return np.array(out).reshape(-1, 2)


def _best(row: dict) -> float | None:
    values = row.get("duration")
    values = [v for v in (values if isinstance(values, list) else [values]) if v]
    return min(values) if values else None


def load_race(session: dict, qualifying: dict | None) -> Race | None:
    key = session["session_key"]
    results = _cached("session_result", key)
    entries = _cached("drivers", key)
    if not results or not entries or not _cached("laps", key):
        return None
    order = _cached("starting_grid", qualifying["session_key"]) if qualifying else []
    timed = _cached("session_result", qualifying["session_key"]) if qualifying else []
    grid = {str(row["driver_number"]): row["position"] for row in order or timed if row.get("position")}
    bests = {str(row["driver_number"]): best for row in timed if (best := _best(row))}
    pole = min(bests.values(), default=None)
    pack = race_pack(session, grid)
    try:
        model = calibrate(pack)
    except (ValueError, np.linalg.LinAlgError):
        return None
    # Unlisted starters (pit lane, no time) line up at the back in a stable order.
    line_up = {driver: place for place, driver in enumerate(model.driver_ids, 1)}
    finish: dict[str, int] = {}
    retired: dict[str, bool] = {}
    for row in sorted(results, key=lambda r: (r.get("position") is None, r.get("position") or 0, -(r.get("number_of_laps") or 0))):
        driver = str(row["driver_number"])
        if row.get("dns") or driver not in line_up:
            continue
        finish[driver] = len(finish) + 1
        retired[driver] = bool(row.get("dnf") or row.get("dsq") or row.get("position") is None)
    laps = model.diagnostics["compound_laps"]
    wet = sum(laps.get(c, 0) for c in ("INTERMEDIATE", "WET")) > .15 * max(1, sum(laps.values()))
    return Race(key, session["year"], session["circuit_short_name"], session["date_start"], model,
                {str(row["driver_number"]): row.get("team_name") or "" for row in entries},
                {str(row["driver_number"]): row.get("name_acronym") or "" for row in entries}, line_up,
                {d: (best / pole - 1) * 100 for d, best in bests.items()} if pole else {}, finish, retired, wet,
                control_counts(_cached("race_control", key)), pass_pairs(pack, model))


def build() -> list[Race]:
    sessions = known_sessions()
    qualifying = {row["meeting_key"]: row for row in sessions if row["session_name"] == "Qualifying"}
    races = [row for row in sessions if row["session_name"] == "Race"]
    with ProcessPoolExecutor(max_workers=6) as pool:
        loaded = list(pool.map(load_race, races, [qualifying.get(row["meeting_key"]) for row in races]))
    return [race for race in loaded if race is not None]


def load() -> list[Race]:
    """The locally built corpus. Never point this at a file from somewhere else: it is a pickle."""
    return pickle.loads(CORPUS.read_bytes())


def main() -> None:
    races = build()
    ROOT.mkdir(parents=True, exist_ok=True)
    payload = pickle.dumps(races)
    CORPUS.write_bytes(payload)
    print(len(races), "races", sum(len(r.passes) for r in races), "close pairs", hashlib.sha256(payload).hexdigest()[:12])


if __name__ == "__main__":
    # Run the imported copy, so pickled races belong to this module and not to __main__.
    from f1_racelab.ml.forecast.corpus import main as run
    run()
