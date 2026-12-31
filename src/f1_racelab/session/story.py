"""Find the moments that shaped a race from its recorded laps, stops, gaps and flags."""
from __future__ import annotations

from collections import defaultdict
from itertools import pairwise

import numpy as np

BATTLE_GAP_S = 1.0
UNDERCUT_WINDOW_LAPS = 6
UNDERCUT_GAP_S = 6.0
STATUS_TITLES = {"safety_car": "Safety car", "vsc": "Virtual safety car", "red": "Red flag"}


def _table(pack: dict) -> tuple[list[str], np.ndarray, int]:
    laps = max(e["payload"]["lap_number"] for e in pack["events"] if e["type"] == "lap")
    ids = [d["driver_id"] for d in pack["drivers"]]
    index = {d: i for i, d in enumerate(ids)}
    line = np.full((len(ids), laps + 1), np.nan)
    for event in pack["events"]:
        if event["type"] == "lap" and event["payload"]["driver_id"] in index:
            line[index[event["payload"]["driver_id"]], event["payload"]["lap_number"]] = event["session_time_seconds"]
    return ids, line, laps


def _stops(pack: dict) -> dict[str, list[tuple[int, str]]]:
    stints = defaultdict(list)
    for event in pack["events"]:
        if event["type"] == "stint":
            stints[event["payload"]["driver_id"]].append((event["payload"]["lap_start"], event["payload"]["compound"]))
    return {d: [(lap - 1, compound or "new") for lap, compound in sorted(rows)[1:] if lap > 1] for d, rows in stints.items()}


def race_story(pack: dict, limit: int = 12) -> list[dict]:
    """The strongest moments, in race order. Each has a time to replay and the drivers involved."""
    if not any(e["type"] == "lap" for e in pack["events"]):
        return []
    ids, line, laps = _table(pack)
    name = {d["driver_id"]: d["name"].split()[-1].title() for d in pack["drivers"]}
    index = {d: i for i, d in enumerate(ids)}
    position = np.full(line.shape, np.nan)
    for lap in range(1, laps + 1):
        order = np.argsort(line[:, lap], kind="stable")
        order = order[np.isfinite(line[order, lap])]
        position[order, lap] = np.arange(1, len(order) + 1)
    stops = _stops(pack)
    leader_time = np.nanmin(np.where(np.isfinite(line), line, np.inf), axis=0)
    found: list[dict] = []

    def add(kind: str, lap: int, seconds: float, title: str, summary: str, drivers: list[str], weight: float,
            known: float) -> None:
        found.append({"id": f"{kind}-{lap}-{'-'.join(drivers)}", "kind": kind, "lap": int(lap), "seconds": round(float(seconds), 2),
                      "known_seconds": round(float(max(known, seconds)), 2),
                      "title": title, "summary": summary, "drivers": drivers, "weight": weight})

    def stopped(driver: str, near: int) -> bool:
        return any(abs(lap - near) <= 1 for lap, _ in stops.get(driver, []))

    # Lead changes
    leads = [next((d for d in ids if position[index[d], lap] == 1), None) for lap in range(1, laps + 1)]
    for lap, (before, after) in enumerate(pairwise(leads), 2):
        if before and after and before != after:
            pit = stopped(before, lap)
            add("lead", lap, line[index[after], lap] - 40, f"{name[after]} takes the lead",
                f"{name[before]} {'gives it up in the pits' if pit else 'loses first place on track'} on lap {lap}.",
                [after, before], 6 if pit else 9, line[index[after], lap])

    # A stop under a red flag is free, so gaining from it is luck and not an undercut.
    red = {int(np.searchsorted(leader_time[1:], e["session_time_seconds"])) + 1 for e in pack["events"]
           if e["type"] == "track_status" and e["payload"].get("status") == "red"}

    # Undercuts: the car behind stops first and comes out ahead once both have stopped.
    for early, rows in stops.items():
        for lap, _ in rows:
            for late, others in stops.items():
                if early == late or early not in index or late not in index:
                    continue
                reply = next((other for other, _ in others if lap < other <= lap + UNDERCUT_WINDOW_LAPS), None)
                a, b = index[early], index[late]
                if reply is None or lap < 3 or reply + 2 > laps or red & set(range(lap, reply + 2)):
                    continue
                gap = line[a, lap - 1] - line[b, lap - 1]
                after = line[a, reply + 2] - line[b, reply + 2]
                if 0 < gap <= UNDERCUT_GAP_S and after < 0 and position[b, lap - 1] <= 10:
                    add("undercut", lap, line[a, lap] - 20, f"{name[early]} undercuts {name[late]}",
                        f"Stops on lap {lap}, {reply - lap} {'lap' if reply - lap == 1 else 'laps'} earlier, and turns a {gap:.1f} s gap into a {-after:.1f} s lead.",
                        [early, late], 9 - position[b, lap - 1] * .4, line[b, reply + 2])

    # Long fights between neighbours in the top ten
    spells: dict[tuple[str, str], int] = {}
    for lap in range(2, laps + 1):
        running = [int(d) for d in np.argsort(position[:, lap]) if position[d, lap] <= 10]
        close = {(ids[a], ids[b]) for a, b in pairwise(running) if line[b, lap] - line[a, lap] < BATTLE_GAP_S}
        for pair in close:
            spells.setdefault(pair, lap)
        for pair in [p for p in spells if p not in close or lap == laps]:
            first = spells.pop(pair)
            length = lap - first + (pair in close)
            if length >= 5:
                place = int(position[index[pair[0]], first])
                add("battle", first, line[index[pair[0]], first] - 30, f"{name[pair[1]]} hunts {name[pair[0]]}",
                    f"Within a second for {length} laps in the fight for P{place}.", list(pair), min(8.5, 3 + length * .25 + (10 - place) * .3),
                    line[index[pair[0]], lap])

    for event in pack["events"]:
        label = STATUS_TITLES.get(event["payload"].get("status", "")) if event["type"] == "track_status" else None
        if label:
            lap = int(np.searchsorted(leader_time[1:], event["session_time_seconds"])) + 1
            add("caution", min(lap, laps), event["session_time_seconds"] - 10, label, f"Race control intervenes on lap {min(lap, laps)}.", [],
                10 if label == "Red flag" else 8, event["session_time_seconds"])

    # Biggest climb from the grid to the flag
    grid: dict[str, int] = {}
    for event in pack["events"]:
        if event["type"] == "position":
            grid.setdefault(event["payload"]["driver_id"], event["payload"]["position"])
    climbs = [(grid[d] - position[index[d], laps], d) for d in ids if d in grid and np.isfinite(position[index[d], laps])]
    if climbs and max(climbs)[0] >= 4:
        gained, driver = max(climbs)
        row = position[index[driver]]
        row_time = line[index[driver]]
        lap = int(np.nanargmax(-np.diff(row[1:]))) + 2
        add("climb", lap, line[index[driver], lap] - 60, f"{name[driver]} climbs {int(gained)} places",
            f"From P{grid[driver]} on the grid to P{int(row[laps])} at the flag. Lap {lap} brings the biggest jump.", [driver], 7.5, row_time[laps])

    timed = [(e["payload"]["lap_duration_seconds"], index[e["payload"]["driver_id"]], e["payload"]["lap_number"]) for e in pack["events"]
             if e["type"] == "lap" and e["payload"].get("lap_duration_seconds") and e["payload"]["driver_id"] in index]
    if timed:
        best, car, at = min(timed)
        add("fastest", at, line[car, at], f"Fastest lap for {name[ids[car]]}", f"{int(best // 60)}:{best % 60:06.3f} on lap {at}.",
            [ids[car]], 5, leader_time[laps])

    finish = [ids[d] for d in np.argsort(line[:, laps]) if np.isfinite(line[d, laps])]
    if len(finish) > 1:
        margin = line[index[finish[1]], laps] - line[index[finish[0]], laps]
        add("finish", laps, line[index[finish[0]], laps] - 25, f"{name[finish[0]]} wins",
            f"{margin:.1f} s ahead of {name[finish[1]]} at the line.", finish[:2], 10, line[index[finish[1]], laps])

    # Keep the strongest, allowing each pair of drivers and each kind only a few entries.
    chosen: list[dict] = []
    for item in sorted(found, key=lambda m: -m["weight"]):
        same = [m for m in chosen if m["kind"] == item["kind"]]
        repeat = any(m["drivers"] == item["drivers"] and m["kind"] == item["kind"] and abs(m["lap"] - item["lap"]) < 6 for m in chosen)
        if len(chosen) < limit and len(same) < 4 and not repeat:
            chosen.append(item)
    return [{k: v for k, v in m.items() if k != "weight"} for m in sorted(chosen, key=lambda m: m["seconds"])]
