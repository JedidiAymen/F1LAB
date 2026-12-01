"""Local coverage checks with synthetic files and no upstream requests."""

import hashlib
import json

import pyarrow.parquet as pq

from f1_racelab.data.replay_inventory import inspect_session, write_inventory
from f1_racelab.session.catalog import DEFAULT_SESSION


def _write_radio(root, *, session_key=9912, seconds=1.0):
    spec = DEFAULT_SESSION
    path = root / "team_radio" / f"{spec.slug}.json"
    path.parent.mkdir()
    path.write_text(json.dumps({
        "slug": spec.slug,
        "session_key": session_key,
        "clock_origin_utc": spec.clock_origin.isoformat(),
        "status": "available",
        "coverage": {"published_rows": 1, "drivers": 1, "reason": "Synthetic metadata"},
        "events": [{
            "id": "test:1",
            "driver_id": "1",
            "acronym": "VER",
            "driver_name": "Driver",
            "team": None,
            "team_color": None,
            "seconds": seconds,
            "observed_at": "2025-09-07T13:00:01Z",
            "availability": "metadata_only",
            "importance": 0,
            "category": "unclassified",
            "reason": "Synthetic marker",
            "related_event_id": None,
            "related_seconds": None,
        }],
    }))
    return path


def test_inventory_reports_optional_data_even_without_valid_replay(tmp_path):
    radio_path = _write_radio(tmp_path)
    replay_path = tmp_path / "replay_packs" / DEFAULT_SESSION.pack_path.name
    replay_path.parent.mkdir()
    replay_path.write_bytes(b"invalid gzip")
    replay, radio, telemetry = inspect_session(DEFAULT_SESSION, tmp_path)

    assert replay.status == "invalid"
    assert replay.sha256 == hashlib.sha256(replay_path.read_bytes()).hexdigest()
    assert radio.status == "metadata_only"
    assert radio.sha256 == hashlib.sha256(radio_path.read_bytes()).hexdigest()
    assert radio.radio_markers == radio.drivers == 1
    assert radio.radio_playable == radio.radio_before_replay == 0
    assert radio.radio_after_replay is radio.radio_in_replay is None
    assert telemetry.status == "missing"
    assert telemetry.telemetry_laps is None

    path = tmp_path / "output" / "inventory.parquet"
    write_inventory([replay, radio, telemetry], path)
    table = pq.read_table(path)
    assert table.schema.metadata[b"f1lab.coverage_schema_version"] == b"1"
    assert table.column("status").to_pylist() == ["invalid", "metadata_only", "missing"]
    assert table.column("radio_playable").to_pylist() == [None, 0, None]
    assert list(path.parent.iterdir()) == [path]


def test_inventory_rejects_radio_for_other_session(tmp_path):
    _write_radio(tmp_path, session_key=9094)
    replay, radio, _ = inspect_session(DEFAULT_SESSION, tmp_path)
    assert replay.status == "missing"
    assert radio.status == "invalid"
    assert "catalogued session" in radio.reason
    assert radio.radio_markers is None


def test_inventory_rejects_radio_with_inconsistent_clock(tmp_path):
    _write_radio(tmp_path, seconds=2)
    _, radio, _ = inspect_session(DEFAULT_SESSION, tmp_path)
    assert radio.status == "invalid"
    assert "timestamp" in radio.reason
