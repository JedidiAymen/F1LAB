"""Radio contracts use invented provider rows and an isolated replay context."""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from f1_racelab.api import create_app
from f1_racelab.session.catalog import DEFAULT_SESSION as SPEC
from f1_racelab.session.team_radio import build_manifest, read_manifest


def row(seconds=0, driver=7, **fields):
    return {
        "session_key": SPEC.session_key,
        "meeting_key": SPEC.meeting_key,
        "date": (SPEC.clock_origin + timedelta(seconds=seconds)).isoformat(),
        "driver_number": driver,
        **fields,
    }


def event(kind, seconds, **payload):
    return {
        "event_id": f"fixture:{kind}:{seconds}",
        "type": kind,
        "session_time_seconds": seconds,
        "sequence": 0,
        "payload": payload,
    }


def pack(*events):
    return {
        "slug": SPEC.slug,
        "clock_origin_utc": SPEC.clock_origin.isoformat(),
        "session": {"provider_key": f"openf1:{SPEC.session_key}"},
        "drivers": [],
        "events": list(events),
    }


def test_signed_utc_clock_deduplication_and_provenance():
    record = row(
        -5, recording_url="https://livetiming.formula1.com/static/x/TeamRadio/test.mp3"
    )
    rows = [
        record,
        {**record, "date": "2025-09-07T14:59:55+02:00"},
        row(date="yesterday"),
        row(session_key=2),
        row(date="2025-09-07T13:00:00"),
        row(86400, driver=3),
    ]
    manifest = build_manifest(SPEC, pack(), rows, "test")
    assert manifest == build_manifest(SPEC, pack(), list(reversed(rows)), "test")
    assert (
        manifest.coverage.duplicates,
        manifest.coverage.rejected,
        manifest.coverage.drivers,
    ) == (1, 3, 2)
    assert [clip.seconds for clip in manifest.events] == [-5, 86400]
    assert [clip.availability for clip in manifest.events] == [
        "metadata_only",
        "missing_reference",
    ]
    assert all(
        clip.duration_seconds is None and clip.recording_url is None
        for clip in manifest.events
    )
    assert "test.mp3" not in manifest.model_dump_json()


@pytest.mark.parametrize(
    "url",
    [
        "https://example.org/static/x/TeamRadio/test.mp3",
        "https://livetiming.formula1.com@evil.org/static/x/TeamRadio/test.mp3",
        "https://[broken",
    ],
)
def test_url_is_never_fetched_or_exposed(url):
    (clip,) = build_manifest(SPEC, pack(), [row(recording_url=url)], "test").events
    assert clip.availability == "missing_reference"
    assert clip.recording_url is None


def test_as_of_context_and_driver_filter():
    events = [
        event("pit_stop", 10, driver_id="7"),
        event("pit_stop", 19, driver_id="8"),
        event("weather", 2, rainfall=False),
        event("weather", 22, rainfall=True),
    ]
    manifest = build_manifest(
        SPEC, pack(*events), [row(5), row(20), row(23, driver=9), row(100)], "test"
    )
    before, box, rain, expired = manifest.events
    assert before.importance == expired.importance == 0
    assert (box.category, box.related_seconds, box.importance) == ("pit stop", 10, 87)
    assert (rain.category, rain.related_seconds) == ("rain change", 22)


def test_api_distinguishes_empty_missing_invalid_and_wrong_session(tmp_path):
    client = TestClient(create_app(radio_root=tmp_path))
    route = f"/api/v1/replay/{SPEC.slug}/radio"
    assert client.get("/api/v1/replay/unknown/radio").status_code == 404
    missing = client.get(route).json()
    assert (
        missing["status"] == "unavailable"
        and missing["coverage"]["published_rows"] is None
    )
    index = tmp_path / f"{SPEC.slug}.json"
    empty = build_manifest(SPEC, pack(), [], "test")
    index.write_text(empty.model_dump_json())
    assert client.get(route).json()["status"] == "empty"
    index.write_text(empty.model_copy(update={"slug": "other"}).model_dump_json())
    assert "invalid" in read_manifest(SPEC, tmp_path).coverage.reason
    index.write_text("{")
    assert client.get(route).json()["status"] == "unavailable"
    bad = build_manifest(SPEC, pack(), [row(meeting_key=1)], "test")
    assert bad.status == "unavailable" and bad.coverage.published_rows == 1
    with pytest.raises(ValueError, match="identity"):
        build_manifest(SPEC, {**pack(), "slug": "wrong"}, [], "test")


def test_failed_build_keeps_last_good_metadata(tmp_path, monkeypatch):
    import gzip
    import json
    import sys

    import httpx

    from f1_racelab.session import team_radio
    from f1_racelab.session.catalog import ReplaySpec

    local_pack = tmp_path / "pack.gz"
    with gzip.open(local_pack, "wt") as stream:
        json.dump(pack(), stream)
    monkeypatch.setattr(ReplaySpec, "pack_path", property(lambda self: local_pack))
    monkeypatch.setattr(team_radio, "RADIO_ROOT", tmp_path)
    monkeypatch.setattr(sys, "argv", ["radio", "--session", SPEC.slug])

    def denied(*args, **kwargs):
        request = httpx.Request("GET", "https://api.openf1.org/v1/team_radio")
        raise httpx.HTTPStatusError(
            "Denied", request=request, response=httpx.Response(403, request=request)
        )

    monkeypatch.setattr(team_radio.OpenF1Client, "get", denied)
    with pytest.raises(SystemExit):
        team_radio.main()
    assert "HTTP 403" in read_manifest(SPEC, tmp_path).coverage.reason
    good = build_manifest(SPEC, pack(), [row()], "test")
    index = tmp_path / f"{SPEC.slug}.json"
    index.write_text(good.model_dump_json())
    with pytest.raises(SystemExit):
        team_radio.main()
    assert read_manifest(SPEC, tmp_path) == good


def test_rate_limit_retry_and_cached_offline_radio(tmp_path, monkeypatch):
    import httpx

    from f1_racelab.data.openf1_qualifying import OpenF1Client

    calls = []
    sleeps = []

    def get(url, params):
        calls.append((url, params))
        request = httpx.Request("GET", url)
        if len(calls) == 1:
            return httpx.Response(429, headers={"Retry-After": "2"}, request=request)
        return httpx.Response(200, json=[row()], request=request)

    with OpenF1Client(tmp_path, interval=0) as client:
        monkeypatch.setattr(client._http, "get", get)
        monkeypatch.setattr(client, "_sleep", sleeps.append)
        records = client.get("team_radio", session_key=SPEC.session_key)
    with OpenF1Client(tmp_path, offline=True) as cached:
        assert cached.get("team_radio", session_key=SPEC.session_key) == records
    assert sleeps[0] == 2
    assert len(calls) == 2
    assert all(url.endswith("/v1/team_radio") for url, _ in calls)


def test_radio_http_requires_an_active_grant_for_exact_metadata(tmp_path):
    import json
    from datetime import UTC, datetime

    digest = "a" * 64
    marker_feed = build_manifest(SPEC, pack(), [row(recording_url=(
        "https://livetiming.formula1.com/static/x/TeamRadio/test.mp3"
    ))], digest)
    index = tmp_path / f"{SPEC.slug}.json"
    index.write_text(marker_feed.model_dump_json())
    catalog = tmp_path / "licensed.json"
    client = TestClient(create_app(radio_root=tmp_path, radio_media_catalog=catalog))
    route = f"/api/v1/replay/{SPEC.slug}/radio"
    grant = {
        "slug": SPEC.slug, "session_key": SPEC.session_key, "metadata_sha256": digest,
        "event_id": marker_feed.events[0].id, "rights_reference": "test fixture",
        "scope": "f1lab_browser_playback",
        "expires_at": (datetime.now(UTC) + timedelta(days=1)).isoformat(),
        "recording_url": "https://example.invalid/fixture.wav", "duration_seconds": 3,
    }

    for grants in ([], [{**grant, "metadata_sha256": "b" * 64}], [grant, grant],
                   [{**grant, "expires_at": "2020-01-01T00:00:00Z"}],
                   [{**grant, "recording_url": "http://example.invalid/fixture.wav"}]):
        catalog.write_text(json.dumps({"version": 1, "grants": grants}))
        response = client.get(route)
        assert response.status_code == 200
        assert response.json()["events"][0]["availability"] == "metadata_only"
        assert response.json()["events"][0]["recording_url"] is None

    catalog.write_text(json.dumps({"version": 1, "grants": [grant]}))
    response = client.get(route)
    assert response.headers["cache-control"] == "no-store"
    (clip,) = response.json()["events"]
    assert clip["availability"] == "playable"
    assert clip["recording_url"] == grant["recording_url"]
    assert "rights_reference" not in response.json()
    assert read_manifest(SPEC, tmp_path).events[0].recording_url is None


def test_provider_playback_points_at_the_official_file_and_never_fetches(tmp_path):
    import hashlib
    import json

    from f1_racelab.data.openf1_qualifying import cache_address
    from f1_racelab.session.catalog import SESSIONS
    from f1_racelab.session.team_radio import attach_provider_media, build_manifest

    spec = SESSIONS["brazil-2024"]
    base = {"session_key": spec.session_key, "meeting_key": spec.meeting_key, "driver_number": 4}
    rows = [
        {**base, "date": "2024-11-03T15:40:00+00:00",
         "recording_url": "https://livetiming.formula1.com/static/2024/São_Paulo/TeamRadio/a.mp3"},
        {**base, "date": "2024-11-03T15:41:00+00:00", "recording_url": "https://example.com/TeamRadio/b.mp3"},
    ]
    payload = json.dumps(rows).encode()
    folder = tmp_path / "team_radio"
    folder.mkdir()
    (folder / cache_address("team_radio", {"session_key": spec.session_key})[1]).write_bytes(payload)
    event = {"sequence": 1, "event_id": "e"}
    pack = {"slug": spec.slug, "clock_origin_utc": spec.clock_origin.isoformat(), "drivers": [],
            "session": {"provider_key": f"openf1:{spec.session_key}"},
            "events": [{**event, "type": "position", "session_time_seconds": 5, "payload": {"driver_id": "4", "position": 3}},
                       {**event, "type": "lap", "session_time_seconds": 400, "payload": {"driver_id": "4", "lap_number": 6}},
                       {**event, "type": "lap", "session_time_seconds": 900, "payload": {"driver_id": "4", "lap_number": 7}}]}
    manifest = build_manifest(spec, pack, rows, hashlib.sha256(payload).hexdigest())
    assert all(clip.recording_url is None for clip in manifest.events)

    official, foreign = attach_provider_media(manifest, tmp_path).events
    assert official.recording_url == "https://livetiming.formula1.com/static/2024/S%C3%A3o_Paulo/TeamRadio/a.mp3"
    assert (official.lap, official.position) == (7, 3)
    assert foreign.availability == "missing_reference"

    (folder / cache_address("team_radio", {"session_key": spec.session_key})[1]).write_bytes(payload + b" ")
    assert attach_provider_media(manifest, tmp_path) is manifest
