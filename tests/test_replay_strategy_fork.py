"""Canonical cutoff and comparison checks for the Monza replay branch."""

import gzip
import json
from datetime import timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from f1_racelab.api import create_app
from f1_racelab.session.catalog import SESSIONS
from f1_racelab.session.replay_source import ReplaySource
from f1_racelab.strategy.replay_fork import (
    ForkRequest,
    ForkUnavailable,
    compare_fork,
    resolve_fork,
)

SPEC = SESSIONS["monza-2025"]


def fixture_replay(*, missing: int = 0, future_extra_s: float = 0.0) -> ReplaySource:
    session = {"season": 2025, "round": 16, "kind": "race", "provider_key": "synthetic"}
    events = []

    def add(kind: str, seconds: float, payload: dict) -> None:
        timestamp = (SPEC.clock_origin + timedelta(seconds=seconds)).isoformat()
        events.append({
            "schema_version": 2, "session": session, "event_id": f"{kind}-{seconds}",
            "type": kind, "source": "fixture", "source_timestamp": timestamp,
            "observed_at": timestamp, "ingested_at": timestamp,
            "session_time_seconds": seconds, "sequence": len(events),
            "quality": "estimated" if kind != "pit_stop" else "measured", "payload": payload,
        })

    add("stint", 1, {"driver_id": "1", "stint_number": 1, "lap_start": 1,
                     "compound": "MEDIUM", "tyre_age_at_start": 2})
    for lap in range(1, 8):
        if lap == missing:
            continue
        add("lap", lap * 100, {"driver_id": "1", "lap_number": lap,
                               "lap_duration_seconds": 90 + (future_extra_s if lap == 4 else 0)})
        if lap == 4:
            add("pit_stop", 410, {"driver_id": "1", "lap_number": lap, "stop_duration_seconds": 2})
            add("stint", 411, {"driver_id": "1", "stint_number": 2, "lap_start": 5,
                               "compound": "SOFT", "tyre_age_at_start": 0})

    return ReplaySource({
        "schema_version": 2, "session": session, "provider": "fixture",
        "clock_origin_utc": SPEC.clock_origin.isoformat(),
        "drivers": [{"driver_id": "1"}], "events": events, "locations": {}, "intervals": {},
    })


def test_cutoff_and_tyre_continuity() -> None:
    source = fixture_replay()
    assert resolve_fork(source, "1", 199.999).lap == 1
    assert resolve_fork(source, "1", 200).lap == 2
    request = ForkRequest(driver_id="1", seconds=205, pit_lap=4, compound="HARD")
    result = compare_fork(source, request)
    assert result.fork.event_id == "lap-200"
    assert [(row.simulated_compound, row.simulated_tyre_lap) for row in result.laps] == [
        ("MEDIUM", 5), ("MEDIUM", 6), ("HARD", 1), ("HARD", 2), ("HARD", 3),
    ]
    changed = compare_fork(fixture_replay(future_extra_s=7), request)
    assert [row.simulated_lap_time_s for row in changed.laps] == [
        row.simulated_lap_time_s for row in result.laps]
    assert changed.laps[1].recorded.lap_time_s == 97
    assert changed.laps[1].cumulative_delta_s != result.laps[1].cumulative_delta_s


def test_missing_record_and_invalid_forks() -> None:
    source = fixture_replay(missing=5)
    request = ForkRequest(driver_id="1", seconds=205, pit_lap=4, compound="HARD")
    rows = compare_fork(source, request).laps
    assert rows[1].recorded.pit_event_id == "pit_stop-410"
    assert rows[2].recorded.lap_time_s is None
    assert rows[3].recorded.lap_time_s is not None
    assert all(row.cumulative_delta_s is None for row in rows[2:])
    with pytest.raises(ValueError, match="Choose a pit lap"):
        compare_fork(source, request.model_copy(update={"pit_lap": 7}))
    with pytest.raises(ForkUnavailable, match="recorded lap completion"):
        resolve_fork(source, "1", 99)


@pytest.mark.skipif(not SPEC.pack_path.is_file(), reason="Monza replay pack unavailable")
def test_recorded_monza_pit_call() -> None:
    source = ReplaySource.from_file(Path(SPEC.pack_path))
    result = compare_fork(source, ForkRequest(driver_id="1", seconds=3050, pit_lap=36, compound="HARD"))
    assert result.fork.lap == 34
    assert result.fork.tyre_age_laps == 34
    assert [row.lap for row in result.laps if row.recorded.pit_event_id] == [37]
    assert [row.lap for row in result.laps if row.simulated_pit] == [36]
    assert result.laps[3].recorded.lap_time_s == 102.349


def test_fork_api_validates_and_preserves_source_fields(tmp_path: Path) -> None:
    path = tmp_path / "pack.json.gz"
    with gzip.open(path, "wt", encoding="utf-8") as handle:
        json.dump(fixture_replay(missing=5).pack, handle)

    url = "/api/v1/replay/monza-2025/strategy-fork"
    anchor = {"driver_id": "1", "seconds": 205.0}
    with TestClient(create_app(path)) as client:
        context = client.get(url, params=anchor)
        assert context.status_code == 200
        assert context.json()["event_id"] == "lap-200"
        assert client.get(url, params={**anchor, "seconds": 99}).status_code == 409
        assert client.get(url, params={**anchor, "seconds": 900}).status_code == 422
        assert client.get(url.replace("monza-2025", "monaco-2023"), params=anchor).status_code == 404

        request = {**anchor, "pit_lap": 4, "compound": "HARD"}
        result = client.post(url, json=request)
        assert result.status_code == 200
        assert result.json()["fork"] == context.json()
        assert result.json()["laps"][1]["recorded"]["pit_event_id"] == "pit_stop-410"
        assert result.json()["laps"][2]["recorded"]["lap_time_s"] is None
        assert client.post(url, json={**request, "pit_lap": 7}).status_code == 422
        assert client.post(url, json={**request, "compound": "WET"}).status_code == 422
