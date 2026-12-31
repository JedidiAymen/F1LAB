"""Offline radio index for a replay. The builder requests JSON metadata only."""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Literal
from urllib.parse import urlsplit

import httpx
from pydantic import AwareDatetime, BaseModel, Field, ValidationError

from f1_racelab.data.openf1_qualifying import OpenF1Client
from f1_racelab.session.catalog import PACK_ROOT, SESSIONS, ReplaySpec

RADIO_ROOT = PACK_ROOT.parent / "team_radio"


class SourceRecord(BaseModel):
    session_key: int
    meeting_key: int
    driver_number: int = Field(gt=0)
    date: AwareDatetime
    recording_url: str | None = None


class RadioMarker(BaseModel):
    id: str
    driver_id: str
    acronym: str
    driver_name: str
    team: str | None
    team_color: str | None
    seconds: float = Field(allow_inf_nan=False)
    observed_at: AwareDatetime
    importance: int = Field(ge=0, le=100)
    category: str
    reason: str
    related_event_id: str | None
    related_seconds: float | None


class RadioEvent(RadioMarker):
    duration_seconds: None = None
    recording_url: None = None
    availability: Literal["metadata_only", "missing_reference"]


class PlayableRadioEvent(RadioMarker):
    duration_seconds: float = Field(gt=0, allow_inf_nan=False)
    recording_url: str
    availability: Literal["playable"]


class Coverage(BaseModel):
    published_rows: int | None = None
    duplicates: int = 0
    rejected: int = 0
    drivers: int = 0
    reason: str


class RadioManifestDetails(BaseModel):
    schema_version: Literal[1] = 1
    slug: str
    session_key: int
    clock_origin_utc: AwareDatetime
    source: Literal["OpenF1"] = "OpenF1"
    source_sha256: str | None = None
    status: Literal["available", "empty", "unavailable"]
    coverage: Coverage


class RadioManifest(RadioManifestDetails):
    events: list[RadioEvent]


class RadioPlaybackManifest(RadioManifestDetails):
    events: list[RadioEvent | PlayableRadioEvent]


def _reference(url: str | None) -> str:
    """Accept official static MP3 identifiers only. Never request this URL."""
    if not url:
        return ""
    try:
        parts = urlsplit(url)
    except ValueError:
        return ""
    if (
        parts.scheme == "https"
        and parts.netloc == "livetiming.formula1.com"
        and parts.path.startswith("/static/")
        and "/TeamRadio/" in parts.path
        and parts.path.endswith(".mp3")
        and not parts.query
        and not parts.fragment
    ):
        return parts.path
    return ""


def _cues(events: list[dict]):
    previous_rain = None
    previous_position: dict[str, int] = {}
    for event in sorted(
        events, key=lambda e: (e["session_time_seconds"], e["sequence"])
    ):
        p = event["payload"]
        driver = p.get("driver_id")
        kind = event["type"]
        if kind == "track_status":
            category, score, label = "track status", 95, p["status"].replace("_", " ")
        elif kind == "pit_stop":
            category, score, label = "pit stop", 90, "driver's pit stop"
        elif kind == "weather":
            rain = p.get("rainfall")
            if rain is None:
                continue
            changed = previous_rain is not None and rain != previous_rain
            previous_rain = rain
            if not changed:
                continue
            category, score, label = "rain change", 80, "rainfall reading changed"
        elif kind in {"position", "position_seed"}:
            old_position = previous_position.get(driver)
            previous_position[driver] = p["position"]
            if old_position is None or old_position == p["position"]:
                continue
            category, score, label = (
                "position change",
                66,
                f"driver moved to P{p['position']}",
            )
        else:
            continue
        yield (
            event["session_time_seconds"],
            driver,
            category,
            score,
            label,
            event["event_id"],
        )


def _context(seconds, driver_id, cues):
    candidates = []
    for stamp, driver, category, weight, label, event_id in cues:
        age = seconds - stamp
        if 0 <= age <= 45 and driver in (None, driver_id):
            candidates.append((weight - int(age / 3), stamp, event_id, category, label))
    if not candidates:
        return {
            "importance": 0,
            "category": "unclassified",
            "reason": "No qualifying replay event in the preceding 45 s.",
            "related_event_id": None,
            "related_seconds": None,
        }
    score, stamp, event_id, category, label = max(candidates)
    return {
        "importance": score,
        "category": category,
        "reason": f"{seconds - stamp:.1f} s after {label}.",
        "related_event_id": event_id,
        "related_seconds": stamp,
    }


def build_manifest(
    spec: ReplaySpec, pack: dict, rows: list, digest: str
) -> RadioManifest:
    origin = datetime.fromisoformat(pack["clock_origin_utc"])
    if (
        pack["slug"] != spec.slug
        or origin != spec.clock_origin
        or (pack["session"]["provider_key"] != f"openf1:{spec.session_key}")
    ):
        raise ValueError("Replay identity or clock mismatch")
    drivers = {entry["driver_id"]: entry for entry in pack["drivers"]}
    cues = tuple(_cues(pack["events"]))
    unique = {}
    duplicates = rejected = 0
    for item in rows:
        try:
            row = SourceRecord.model_validate(item)
        except ValidationError:
            rejected += 1
            continue
        if (row.session_key, row.meeting_key) != (spec.session_key, spec.meeting_key):
            rejected += 1
            continue
        driver = str(row.driver_number)
        stamp = row.date.astimezone(UTC)
        reference = _reference(row.recording_url)
        identity = json.dumps([row.session_key, driver, stamp.isoformat(), reference])
        event_id = "radio:" + hashlib.sha256(identity.encode()).hexdigest()[:24]
        if event_id in unique:
            duplicates += 1
            continue
        seconds = (stamp - origin).total_seconds()
        detail = drivers.get(driver, {})
        unique[event_id] = RadioEvent(
            id=event_id,
            driver_id=driver,
            acronym=detail.get("acronym") or driver,
            driver_name=detail.get("name") or f"Driver {driver}",
            team=detail.get("team"),
            team_color=detail.get("team_color"),
            seconds=seconds,
            observed_at=stamp,
            availability="metadata_only" if reference else "missing_reference",
            **_context(seconds, driver, cues),
        )
    events = sorted(unique.values(), key=lambda event: (event.seconds, event.id))
    reason = (
        "Published selection of team radio. Playback permission unverified."
        if events
        else "Provider returned zero rows."
        if not rows
        else "No valid rows for this session."
    )
    return RadioManifest(
        slug=spec.slug,
        session_key=spec.session_key,
        clock_origin_utc=origin,
        source_sha256=digest,
        status="available" if events else "unavailable" if rows else "empty",
        coverage=Coverage(
            published_rows=len(rows),
            rejected=rejected,
            duplicates=duplicates,
            drivers=len({event.driver_id for event in events}),
            reason=reason,
        ),
        events=events,
    )


def read_manifest(spec: ReplaySpec, root: Path) -> RadioManifest:
    try:
        manifest = RadioManifest.model_validate_json(
            (root / f"{spec.slug}.json").read_bytes()
        )
        if (manifest.slug, manifest.session_key, manifest.clock_origin_utc) != (
            spec.slug,
            spec.session_key,
            spec.clock_origin,
        ):
            raise ValueError("wrong session")
        return manifest
    except FileNotFoundError:
        reason = "Radio metadata has not been built locally."
    except (OSError, ValueError):
        reason = "Local radio manifest is invalid or unreadable."
    return _unavailable(spec, reason)


def _unavailable(spec: ReplaySpec, reason: str) -> RadioManifest:
    return RadioManifest(
        slug=spec.slug,
        session_key=spec.session_key,
        clock_origin_utc=spec.clock_origin,
        status="unavailable",
        coverage=Coverage(reason=reason),
        events=[],
    )


def _publish(manifest: RadioManifest, root: Path) -> None:
    with NamedTemporaryFile(dir=root, delete=False, mode="w") as stream:
        stream.write(manifest.model_dump_json())
    Path(stream.name).replace(root / f"{manifest.slug}.json")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--session", choices=SESSIONS, action="append")
    parser.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    RADIO_ROOT.mkdir(parents=True, exist_ok=True)
    failures = []
    with OpenF1Client(offline=args.offline) as client:
        for slug in args.session or SESSIONS:
            spec = SESSIONS[slug]
            try:
                with gzip.open(spec.pack_path, "rt") as stream:
                    pack = json.load(stream)
                rows = client.get("team_radio", session_key=spec.session_key)
                digest = client.hashes[f"team_radio?session_key={spec.session_key}"]
                manifest = build_manifest(spec, pack, rows, digest)
            except httpx.HTTPStatusError as exc:
                manifest = _unavailable(
                    spec, f"Provider returned HTTP {exc.response.status_code}."
                )
            except httpx.TransportError:
                manifest = _unavailable(
                    spec, "Could not reach the historical metadata provider."
                )
            except FileNotFoundError:
                manifest = _unavailable(
                    spec, "Replay pack or cached radio metadata missing."
                )
            except (OSError, TypeError, ValueError, KeyError):
                manifest = _unavailable(
                    spec, "Invalid source metadata or replay input."
                )
            if manifest.status == "unavailable":
                failures.append(slug)
            previous = read_manifest(spec, RADIO_ROOT)
            if manifest.status != "unavailable" or previous.status == "unavailable":
                _publish(manifest, RADIO_ROOT)
            print(slug, manifest.status, manifest.coverage.model_dump())
    if failures:
        raise SystemExit("Radio metadata unavailable for " + ", ".join(failures))


if __name__ == "__main__":
    main()
