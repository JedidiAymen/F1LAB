"""Offline session discovery and selective request planning using synthetic snapshots."""

import json
from datetime import datetime

from f1_racelab.data.openf1_cache_inventory import discover_sessions, inventory
from f1_racelab.data.openf1_qualifying import cache_address


def _cache(root, endpoint, params, rows):
    _, filename = cache_address(endpoint, params)
    destination = root / endpoint / filename
    destination.parent.mkdir(exist_ok=True)
    destination.write_text(json.dumps(rows))
    return destination


def _session(key, *, name="Race", date="2025-09-07", cancelled=False):
    return {
        "session_key": key, "meeting_key": key + 100, "year": 2025,
        "session_type": "Race" if name == "Race" else "Practice", "session_name": name,
        "date_start": f"{date}T13:00:00Z", "date_end": f"{date}T15:00:00Z",
        "is_cancelled": cancelled,
    }


def test_discovery_deduplicates_and_withholds_conflicting_session_rows(tmp_path):
    race, practice, collision = _session(101), _session(102, name="Practice 1"), _session(103)
    _cache(tmp_path, "sessions", {"year": 2025}, [race, practice, collision])
    _cache(tmp_path, "sessions", {"session_key": 101}, [race])
    _cache(tmp_path, "sessions", {"session_key": 103}, [collision | {"meeting_key": 999}])
    damaged = _cache(tmp_path, "sessions", {"year": 2024}, [])
    damaged.write_text("{")

    sessions, issues = discover_sessions(tmp_path)
    assert [session.session_key for session in sessions] == [101, 102]
    assert issues == [
        f"sessions/{damaged.name}: unreadable session snapshot",
        "session_key=103: conflicting cached session records",
    ]
    assert damaged.read_text() == "{"


def test_queue_plans_only_selected_uncached_exact_requests_for_elapsed_races(tmp_path):
    eligible, rosterless = _session(101), _session(102)
    _cache(tmp_path, "sessions", {"year": 2025}, [
        eligible, rosterless, _session(103, cancelled=True), _session(104, date="2025-12-01"),
        _session(105, name="Practice 1"),
    ])
    _cache(tmp_path, "drivers", {"session_key": 101}, [
        {"meeting_key": 201, "session_key": 101, "driver_number": 44},
        {"meeting_key": 201, "session_key": 101, "driver_number": 1},
    ])
    _cache(tmp_path, "location", {"session_key": 101, "driver_number": 44}, [])
    broken = _cache(tmp_path, "car_data", {"session_key": 101, "driver_number": 1}, [])
    broken.write_bytes(b"")

    request = {
        "through": datetime.fromisoformat("2025-09-08T00:00:00Z"),
        "queue_limit": 2,
        "endpoints": {"location", "car_data"},
    }
    report = inventory(tmp_path, tmp_path, **request)
    assert report == inventory(tmp_path, tmp_path, **request)
    queue = report["backfill"]
    assert queue["eligible_requests_with_known_parameters"] == 3
    assert queue["eligible_races_without_valid_driver_roster"] == 1
    assert [(row["resource"], row["status"]) for row in queue["requests"]] == [
        ("location?driver_number=1&session_key=101", "missing"),
        ("car_data?driver_number=1&session_key=101", "invalid"),
    ]
    assert report["seasons"][2025]["sessions"] == 5
    assert report["seasons"][2025]["session_types"] == {"Practice": 1, "Race": 4}
    sessions = {row["session_key"]: row for row in report["sessions"]}
    assert sessions[101]["resources"]["location"] == {"missing": 1, "present_unchecked": 1}
    assert sessions[102]["resources"]["location"] is None
    assert not inventory(tmp_path, tmp_path, through=None, queue_limit=2)["backfill"]["requests"]
    assert broken.read_bytes() == b""


def test_prior_same_session_pit_absence_suppresses_backfill(tmp_path):
    from f1_racelab.session.catalog import SESSIONS

    spec = SESSIONS["monaco-2023"]
    key = spec.session_key
    race = _session(key, date="2023-05-28") | {"year": 2023, "meeting_key": spec.meeting_key}
    _cache(tmp_path, "sessions", {"year": 2023}, [race])
    replay_dir = tmp_path / "replay_packs"
    replay_dir.mkdir()
    replay_dir.joinpath(spec.pack_path.name).with_suffix(".manifest.json").write_text(json.dumps({
        "session": {"provider_key": f"openf1:{key}", "season": 2023,
                    "round": spec.round, "kind": "race"},
        "coverage": {"unavailable_resources": {"pit": "HTTP 404: absent"}},
    }))

    report = inventory(tmp_path, tmp_path, through=datetime.fromisoformat("2023-06-01T00:00:00Z"),
                       queue_limit=1, endpoints={"pit"})
    assert report["sessions"][0]["resources"]["pit"] == {"known_absent": 1}
    assert report["backfill"]["requests"] == []
