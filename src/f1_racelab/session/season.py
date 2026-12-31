"""Season results and race reports from cached OpenF1 sessions.

Offline and deterministic: every figure comes from recorded results, laps,
stints and grids. The driver rating is F1LAB's own formula (``RATING_PARTS``)
and is not an official score.

Command: ``python -m f1_racelab.session.season``.
"""
from __future__ import annotations

import json
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime
from itertools import pairwise
from pathlib import Path

import numpy as np

from f1_racelab.data.openf1_qualifying import RAW_ROOT
from f1_racelab.ml.forecast.corpus import _cached, control_counts
from f1_racelab.ml.forecast.fetch import known_sessions
from f1_racelab.session.catalog import SESSIONS

ROOT = Path(__file__).resolve().parents[3] / "data/processed/season"
SLOW_LAP = 1.07  # A lap this far off the field's median lap is traffic, damage or a caution.
MIN_PACE_LAPS = 8
BASE_RATING = 6.0
POINTS = (25, 18, 15, 12, 10, 8, 6, 4, 2, 1)
RATING_PARTS = {
    "result": "0.1 for each place above or below the middle of the field, at most 1",
    "places": "0.12 for each place gained or lost from the grid, at most 1",
    "pace": "1 for each 1% faster or slower than the field, at most 1",
    "teammate": "2 for each 1% faster or slower than the teammate, at most 0.8",
    "consistency": "how steady the lap times were next to the field, at most 0.5",
}


def _seconds(value: str, origin: datetime) -> float:
    return (datetime.fromisoformat(value) - origin).total_seconds()


def line_times(laps: list[dict], origin: datetime) -> dict[int, dict[int, float]]:
    """When each car ended each lap. The next lap's start is used where a lap has no time, as lap 1 often does."""
    started: dict[int, dict[int, dict]] = defaultdict(dict)
    for row in laps:
        if row.get("date_start"):
            started[row["driver_number"]][row["lap_number"]] = row
    ends: dict[int, dict[int, float]] = {}
    for driver, rows in started.items():
        ends[driver] = {}
        for lap, row in rows.items():
            if row.get("lap_duration"):
                ends[driver][lap] = _seconds(row["date_start"], origin) + row["lap_duration"]
            elif lap + 1 in rows:
                ends[driver][lap] = _seconds(rows[lap + 1]["date_start"], origin)
    return ends


def lap_chart(ends: dict[int, dict[int, float]], laps: int) -> tuple[dict[int, list], dict[int, list]]:
    """Order and gap to the leader at the line after each lap; None where a car did not complete it."""
    order: dict[int, list] = {d: [None] * laps for d in ends}
    gap: dict[int, list] = {d: [None] * laps for d in ends}
    for lap in range(1, laps + 1):
        crossed = sorted((times[lap], d) for d, times in ends.items() if lap in times)
        for place, (at, driver) in enumerate(crossed, 1):
            order[driver][lap - 1] = place
            gap[driver][lap - 1] = round(at - crossed[0][0], 1)
    return order, gap


def pace_table(laps: list[dict], stops: dict[int, set[int]]) -> dict[int, dict]:
    """Median pace against the field on the same lap, in percent, and how much it varied."""
    by_lap: dict[int, dict[int, float]] = defaultdict(dict)
    for row in laps:
        driver, lap = row["driver_number"], row["lap_number"]
        if row.get("lap_duration") and lap > 1 and not {lap, lap - 1} & stops.get(driver, set()):
            by_lap[lap][driver] = row["lap_duration"]
    relative: dict[int, list[float]] = defaultdict(list)
    typical = {lap: float(np.median(list(times.values()))) for lap, times in by_lap.items() if len(times) >= 5}
    green = float(np.median(list(typical.values()))) if typical else 0.0
    for lap, middle in typical.items():
        if middle > green * SLOW_LAP:
            continue
        for driver, seconds in by_lap[lap].items():
            if seconds < middle * SLOW_LAP:
                relative[driver].append((seconds / middle - 1) * 100)
    out = {}
    for driver, values in relative.items():
        if len(values) >= MIN_PACE_LAPS:
            middle = float(np.median(values))
            out[driver] = {"pace_pct": round(middle, 3), "spread_pct": round(float(np.median(np.abs(np.array(values) - middle))), 3),
                           "laps": len(values)}
    return out


def rate(rows: list[dict]) -> None:
    """Add ``rating`` and its parts to each result row. Retired cars are judged on pace alone."""
    timed = [row for row in rows if row["pace_pct"] is not None]
    spread = float(np.median([row["spread_pct"] for row in timed])) if timed else 0.0
    middle = (len(rows) + 1) / 2

    def clip(value: float, most: float) -> float:
        return round(float(np.clip(value, -most, most)), 2)

    for row in rows:
        row["rating"], row["parts"] = None, {}
        if row["pace_pct"] is None:
            continue
        mates = [other["pace_pct"] for other in timed if other["team"] == row["team"] and other is not row]
        finished = row["status"] == "finished"
        parts = {
            "result": clip(.1 * (middle - row["position"]), 1) if finished else 0.0,
            "places": clip(.12 * (row["grid"] - row["position"]), 1) if finished and row["grid"] else 0.0,
            "pace": clip(-row["pace_pct"], 1),
            "teammate": clip(2 * (mates[0] - row["pace_pct"]), .8) if mates else 0.0,
            "consistency": clip(.5 * (1 - row["spread_pct"] / spread), .5) if spread else 0.0,
        }
        row["parts"] = parts
        row["rating"] = round(float(np.clip(BASE_RATING + sum(parts.values()), 1, 10)), 1)


def fill_points(rows: list[dict], year: int) -> bool:
    """Award points the provider left out, from the finishing place. The fastest lap scored until 2024."""
    timed = [row for row in rows if row["best_lap"]]
    fastest = min(timed, key=lambda row: row["best_lap"]) if timed else None
    filled = False
    for row in rows:
        if row["status"] == "finished" and row["position"] <= len(POINTS) and not row["points"]:
            row["points"] = float(POINTS[row["position"] - 1] + (year <= 2024 and row is fastest))
            filled = True
    return filled


def _status(row: dict) -> str:
    return next((name for name in ("dsq", "dns", "dnf") if row.get(name)), "finished" if row.get("position") else "dnf")


def _people(key: int) -> dict[int, dict]:
    return {row["driver_number"]: {"number": row["driver_number"], "acronym": row.get("name_acronym") or str(row["driver_number"]),
                                   "name": row.get("full_name") or "", "team": row.get("team_name") or "",
                                   "color": row.get("team_colour") or "8a8a99"} for row in _cached("drivers", key)}


def race_report(session: dict, qualifying: dict | None) -> dict | None:
    key = session["session_key"]
    results, people, laps = _cached("session_result", key), _people(key), _cached("laps", key)
    if not results or not people:
        return None
    origin = datetime.fromisoformat(session["date_start"])
    start = (_cached("starting_grid", qualifying["session_key"]) or _cached("session_result", qualifying["session_key"])) if qualifying else []
    grid = {row["driver_number"]: row["position"] for row in start if row.get("position")}
    total = max((row.get("number_of_laps") or 0 for row in results), default=0)
    stints: dict[int, list[dict]] = defaultdict(list)
    for row in sorted(_cached("stints", key), key=lambda r: (r["driver_number"], r.get("lap_start") or 0)):
        if row.get("lap_start") and row.get("lap_end") and row["lap_end"] >= row["lap_start"]:
            stints[row["driver_number"]].append({"from": row["lap_start"], "to": min(row["lap_end"], total),
                                                 "compound": row.get("compound") or "UNKNOWN", "age": row.get("tyre_age_at_start") or 0})
    stops = {driver: {row["from"] - 1 for row in rows[1:]} for driver, rows in stints.items()}
    order, gap = lap_chart(line_times(laps, origin), total)
    pace = pace_table(laps, stops)
    best: dict[int, tuple[float, int]] = {}
    for lap_row in laps:
        if lap_row.get("lap_duration") and lap_row["lap_duration"] < best.get(lap_row["driver_number"], (float("inf"), 0))[0]:
            best[lap_row["driver_number"]] = (lap_row["lap_duration"], lap_row["lap_number"])
    rows: list[dict] = []
    for row in sorted(results, key=lambda r: (r.get("position") is None, r.get("position") or 0, -(r.get("number_of_laps") or 0))):
        driver = row["driver_number"]
        if driver not in people:
            continue
        seconds, lap = best.get(driver, (None, None))
        rows.append({**people[driver], "position": len(rows) + 1, "official_position": row.get("position"), "status": _status(row),
                     "grid": grid.get(driver), "points": row.get("points") or 0, "laps": row.get("number_of_laps") or 0,
                     "stops": max(0, len(stints.get(driver, [])) - 1), "best_lap": seconds, "best_lap_number": lap,
                     "pace_pct": pace.get(driver, {}).get("pace_pct"), "spread_pct": pace.get(driver, {}).get("spread_pct")})
    filled = fill_points(rows, session["year"])
    rate(rows)
    leaders = [next((d for d in order if order[d][lap] == 1), None) for lap in range(total)]
    timed = [row for row in rows if row["best_lap"]]
    climbers = [row for row in rows if row["status"] == "finished" and row["grid"]]
    rated = [row for row in rows if row["rating"] is not None]
    slug = next((spec.slug for spec in SESSIONS.values() if spec.session_key == key), None)
    return {
        "key": key, "year": session["year"], "circuit": session["circuit_short_name"], "country": session["country_name"],
        "date": session["date_start"][:10], "laps": total, "replay": slug, "points_filled": filled, "source": "OpenF1 v1", "results": rows,
        "order": {str(d): values for d, values in order.items()}, "gap": {str(d): values for d, values in gap.items()},
        "stints": {str(d): values for d, values in stints.items()}, "rating_parts": RATING_PARTS,
        "facts": {
            "lead_changes": sum(a != b for a, b in pairwise(leaders) if a and b),
            "laps_led": Counter(d for d in leaders if d).most_common(5),
            "fastest_lap": min(timed, key=lambda r: r["best_lap"])["number"] if timed else None,
            "climber": max(climbers, key=lambda r: r["grid"] - r["position"])["number"] if climbers else None,
            "best_rated": max(rated, key=lambda r: r["rating"])["number"] if rated else None,
            **control_counts(_cached("race_control", key)),
        },
    }


def _calendar() -> list[tuple[dict, dict | None]]:
    sessions = known_sessions()
    qualifying = {row["meeting_key"]: row for row in sessions if row["session_name"] == "Qualifying"}
    return [(row, qualifying.get(row["meeting_key"])) for row in sessions if row["session_name"] == "Race"]


def _meetings() -> dict[int, str]:
    found = {}
    for path in (RAW_ROOT / "meetings").glob("*.json"):
        for row in json.loads(path.read_bytes()):
            found[row["meeting_key"]] = row["meeting_name"]
    return found


def season(year: int, reports: list[dict], sprints: dict[int, dict], missing: list[str]) -> dict:
    """What the season page needs: people, and one compact result list per round."""
    people: dict[int, dict] = {}
    races = []
    for number, report in enumerate(reports, 1):
        people.update({row["number"]: {k: row[k] for k in ("number", "acronym", "name", "team", "color")} for row in report["results"]})
        sprint = sprints.get(report["meeting_key"])
        for row in sprint["people"].values() if sprint else ():
            people.setdefault(row["number"], row)
        races.append({**{k: report[k] for k in ("key", "circuit", "country", "date", "name", "laps", "replay", "points_filled", "facts")}, "round": number,
                      "results": [{k: row[k] for k in ("number", "team", "position", "status", "grid", "points", "rating")} for row in report["results"]],
                      "sprint": sprint["points"] if sprint else None})
    return {"year": year, "drivers": list(people.values()), "races": races, "missing": missing, "source": "OpenF1 v1"}


def read(name: str) -> dict:
    """A built season (``2026``) or race report (``races/9912``)."""
    return json.loads((ROOT / f"{name}.json").read_bytes())


def main() -> None:
    (ROOT / "races").mkdir(parents=True, exist_ok=True)
    names, calendar = _meetings(), _calendar()
    with ProcessPoolExecutor(max_workers=4) as pool:
        built = list(pool.map(race_report, *zip(*calendar, strict=True)))
    by_year: dict[int, list[dict]] = defaultdict(list)
    missing: dict[int, list[str]] = defaultdict(list)
    for (session, _), report in zip(calendar, built, strict=True):
        if report is None:
            missing[session["year"]].append(session["circuit_short_name"])
            continue
        report["name"] = names.get(session["meeting_key"]) or f"{session['country_name']} Grand Prix"
        report["meeting_key"] = session["meeting_key"]
        (ROOT / "races" / f"{report['key']}.json").write_text(json.dumps(report, separators=(",", ":"), allow_nan=False))
        by_year[session["year"]].append(report)
    sprints: dict[int, dict] = {}
    for row in known_sessions():
        if row["session_name"] != "Sprint":
            continue
        results = _cached("session_result", row["session_key"])
        if not results:
            missing[row["year"]].append(f"{row['circuit_short_name']} sprint")
            continue
        entrants = _people(row["session_key"])
        sprints[row["meeting_key"]] = {"people": entrants, "points": [
            {"number": r["driver_number"], "team": entrants.get(r["driver_number"], {}).get("team", ""), "points": r["points"]}
            for r in results if r.get("points")]}
    index = [{"year": year, "races": [{**{k: r[k] for k in ("key", "name", "circuit", "country", "date", "replay")}, "round": i}
                                      for i, r in enumerate(by_year[year], 1)]} for year in sorted(by_year, reverse=True)]
    (ROOT / "index.json").write_text(json.dumps(index, separators=(",", ":")))
    for year, reports in by_year.items():
        (ROOT / f"{year}.json").write_text(json.dumps(season(year, reports, sprints, missing[year]), separators=(",", ":"), allow_nan=False))
        points: Counter = Counter()
        for report in reports:
            for row in [*report["results"], *(sprints.get(report["meeting_key"], {}).get("points") or [])]:
                points[row["number"]] += row["points"]
        who = {row["number"]: row["acronym"] for report in reports for row in report["results"]}
        print(year, f"{len(reports)} races, missing {missing[year]}", [(who.get(d), p) for d, p in points.most_common(5)])


if __name__ == "__main__":
    main()
