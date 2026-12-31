"""Fill the OpenF1 cache with what the race corpus needs.

Only missing resources are requested, at the client's public rate limit.
Command: ``python -m f1_racelab.ml.forecast.fetch``.
"""
from __future__ import annotations

import json
from datetime import UTC, datetime

import httpx

from f1_racelab.data.openf1_qualifying import RAW_ROOT, OpenF1Client, cache_address

RACE = ("session_result", "drivers", "starting_grid", "laps", "stints", "pit", "race_control", "weather", "intervals")
QUALIFYING = ("session_result", "drivers", "starting_grid")
SPRINT = ("session_result", "drivers")  # Championship points only.


def known_sessions() -> list[dict]:
    """Every completed session in the cached calendars, oldest first."""
    found: dict[int, dict] = {}
    for path in sorted((RAW_ROOT / "sessions").glob("*.json"), key=lambda item: item.stat().st_mtime):
        for row in json.loads(path.read_bytes()):
            found[row["session_key"]] = row
    now = datetime.now(UTC)
    return sorted((row for row in found.values() if not row.get("is_cancelled")
                   and datetime.fromisoformat(row["date_end"]) < now), key=lambda row: row["date_start"])


def main() -> None:
    fetched = missing = 0
    with OpenF1Client() as client:
        for session in known_sessions():
            endpoints = {"Race": RACE, "Qualifying": QUALIFYING, "Sprint": SPRINT}.get(session["session_name"], ())
            for endpoint in endpoints:
                key = session["session_key"]
                if (RAW_ROOT / endpoint / cache_address(endpoint, {"session_key": key})[1]).exists():
                    continue
                try:
                    rows = client.get(endpoint, session_key=key)
                    fetched += 1
                    print(session["year"], session["circuit_short_name"], endpoint, len(rows), flush=True)
                except (httpx.HTTPStatusError, httpx.TransportError) as exc:
                    missing += 1
                    print(session["year"], session["circuit_short_name"], endpoint, "UNAVAILABLE", str(exc)[:80], flush=True)
    print(f"done: {fetched} fetched, {missing} unavailable", flush=True)


if __name__ == "__main__":
    main()
