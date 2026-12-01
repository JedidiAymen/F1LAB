"""Build a validated local coverage inventory without contacting any provider."""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import zlib
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Literal

import pyarrow as pa
import pyarrow.parquet as pq
from pydantic import ValidationError

from f1_racelab.session.catalog import PACK_ROOT, SESSIONS, ReplaySpec
from f1_racelab.session.replay_source import ReplaySource
from f1_racelab.session.team_radio import RadioManifest
from f1_racelab.telemetry.lap_library import LapLibrary, load_lap


@dataclass
class CoverageRow:
    slug: str
    season: int
    session_key: int
    artifact: Literal["replay", "radio", "telemetry"]
    status: str = "missing"
    sha256: str | None = None
    reason: str | None = None
    duration_seconds: float | None = None
    drivers: int | None = None
    discrete_events: int | None = None
    location_samples: int | None = None
    drivers_without_location: list[str] = field(default_factory=list)
    unavailable_resources: list[str] = field(default_factory=list)
    telemetry_laps: int | None = None
    radio_markers: int | None = None
    radio_before_replay: int | None = None
    radio_in_replay: int | None = None
    radio_after_replay: int | None = None
    radio_playable: int | None = None


SCHEMA = pa.schema([
    ("slug", pa.string()),
    ("season", pa.int32()),
    ("session_key", pa.int32()),
    ("artifact", pa.string()),
    ("status", pa.string()),
    ("sha256", pa.string()),
    ("reason", pa.string()),
    ("duration_seconds", pa.float64()),
    ("drivers", pa.int32()),
    ("discrete_events", pa.int32()),
    ("location_samples", pa.int32()),
    ("drivers_without_location", pa.list_(pa.string())),
    ("unavailable_resources", pa.list_(pa.string())),
    ("telemetry_laps", pa.int32()),
    ("radio_markers", pa.int32()),
    ("radio_before_replay", pa.int32()),
    ("radio_in_replay", pa.int32()),
    ("radio_after_replay", pa.int32()),
    ("radio_playable", pa.int32()),
], metadata={b"f1lab.coverage_schema_version": b"1"})


def _inspect(
    spec: ReplaySpec,
    artifact: Literal["replay", "radio", "telemetry"],
    path: Path,
    validate: Callable[[CoverageRow, bytes], None],
) -> CoverageRow:
    row = CoverageRow(spec.slug, spec.season, spec.session_key, artifact)
    try:
        payload = path.read_bytes()
        row.sha256 = hashlib.sha256(payload).hexdigest()
    except FileNotFoundError:
        row.reason = "Local artifact is missing."
        return row
    except OSError as exc:
        row.status, row.reason = "invalid", f"Cannot read local artifact: {exc.strerror}"
        return row

    try:
        validate(row, payload)
    except ValidationError:
        return CoverageRow(spec.slug, spec.season, spec.session_key, artifact,
                           status="invalid", sha256=row.sha256,
                           reason="Artifact fails schema validation.")
    except (OSError, EOFError, ValueError, TypeError, KeyError, IndexError,
            AttributeError, zlib.error) as exc:
        return CoverageRow(spec.slug, spec.season, spec.session_key, artifact,
                           status="invalid", sha256=row.sha256,
                           reason=f"{type(exc).__name__}: {exc}")
    return row


def inspect_session(spec: ReplaySpec, processed_root: Path) -> list[CoverageRow]:
    """Validate the same artifact formats consumed by the replay API."""
    pack_path = processed_root / "replay_packs" / spec.pack_path.name
    radio_path = processed_root / "team_radio" / f"{spec.slug}.json"
    library_root = processed_root / "telemetry_laps" / spec.slug
    duration: float | None = None

    def check_replay(row: CoverageRow, payload: bytes) -> None:
        nonlocal duration
        pack = json.loads(gzip.decompress(payload))
        if not isinstance(pack, dict):
            raise TypeError("Replay pack must be a JSON object")
        source = ReplaySource(pack)
        if (
            source.pack.get("slug", spec.slug) != spec.slug
            or (source.session.season, source.session.round, source.session.kind,
                source.session.provider_key, source.clock_origin)
            != (spec.season, spec.round, "race", f"openf1:{spec.session_key}", spec.clock_origin)
        ):
            raise ValueError("Replay pack does not belong to the catalogued session")
        if not source.events or source.duration_seconds <= 0:
            raise ValueError("Replay pack has no timed race events")
        source.state_at(source.duration_seconds)

        roster = {driver["driver_id"] for driver in source.pack["drivers"]}
        if not roster or len(roster) != len(source.pack["drivers"]):
            raise ValueError("Replay roster is empty or has duplicate drivers")
        if any(event.session != source.session for event in source.events):
            raise ValueError("Replay event belongs to another session")
        row.status = "valid"
        row.drivers = len(roster)
        row.discrete_events = len(source.events)
        row.location_samples = sum(len(points) for points in source.locations.values())
        row.drivers_without_location = sorted(
            driver for driver in roster if not source.locations.get(driver)
        )
        row.unavailable_resources = sorted(
            source.pack.get("coverage", {}).get("unavailable_resources", {})
        )
        duration = row.duration_seconds = source.duration_seconds

    def check_radio(row: CoverageRow, payload: bytes) -> None:
        manifest = RadioManifest.model_validate_json(payload)
        if (manifest.slug, manifest.session_key, manifest.clock_origin_utc) != (
            spec.slug, spec.session_key, spec.clock_origin
        ):
            raise ValueError("Radio manifest does not belong to the catalogued session")
        events = manifest.events
        drivers = len({event.driver_id for event in events})
        coverage = manifest.coverage
        if (
            len({event.id for event in events}) != len(events)
            or coverage.drivers != drivers
            or bool(events) != (manifest.status == "available")
            or (coverage.published_rows is not None
                and coverage.published_rows != len(events) + coverage.duplicates + coverage.rejected)
        ):
            raise ValueError("Radio event counts or status disagree with manifest coverage")
        if any(abs((event.observed_at - spec.clock_origin).total_seconds() - event.seconds) > .001
               for event in events):
            raise ValueError("Radio event timestamp does not match its session clock")
        row.status = "metadata_only" if manifest.status == "available" else manifest.status
        row.reason = coverage.reason
        row.drivers = drivers
        row.radio_markers = len(events)
        row.radio_playable = sum(event.recording_url is not None for event in events)
        row.radio_before_replay = sum(event.seconds < 0 for event in events)
        if duration is not None:
            row.radio_in_replay = sum(0 <= event.seconds <= duration for event in events)
            row.radio_after_replay = sum(event.seconds > duration for event in events)

    def check_telemetry(row: CoverageRow, payload: bytes) -> None:
        library = LapLibrary.model_validate_json(payload)
        if (library.session_slug, library.session_key, library.meeting_key) != (
            spec.slug, spec.session_key, spec.meeting_key
        ):
            raise ValueError("Telemetry library does not belong to the catalogued session")
        for driver in library.drivers:
            for lap in driver.laps:
                load_lap(library_root, library, driver.driver_number, lap.lap_number)
        row.drivers = sum(bool(driver.laps) for driver in library.drivers)
        row.telemetry_laps = sum(len(driver.laps) for driver in library.drivers)
        row.status = "valid" if row.telemetry_laps else "empty"

    return [
        _inspect(spec, "replay", pack_path, check_replay),
        _inspect(spec, "radio", radio_path, check_radio),
        _inspect(spec, "telemetry", library_root / "manifest.json", check_telemetry),
    ]


def write_inventory(rows: list[CoverageRow], output: Path) -> None:
    """Atomically publish a typed Parquet coverage table."""
    table = pa.Table.from_pylist([asdict(row) for row in rows], schema=SCHEMA)
    output.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=output.parent, delete=False) as stream:
        temporary = Path(stream.name)
    try:
        pq.write_table(table, temporary)
        temporary.replace(output)
    finally:
        temporary.unlink(missing_ok=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--processed-root", type=Path, default=PACK_ROOT.parent)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--session", choices=SESSIONS, action="append")
    args = parser.parse_args()
    rows = [
        row
        for slug in dict.fromkeys(args.session or SESSIONS)
        for row in inspect_session(SESSIONS[slug], args.processed_root)
    ]
    if args.output is not None:
        write_inventory(rows, args.output)
    print(json.dumps({"schema_version": 1, "coverage": [asdict(row) for row in rows]}, indent=2))
    return int(any(row.status == "invalid" or
                   (row.artifact == "replay" and row.status != "valid") for row in rows))


if __name__ == "__main__":
    raise SystemExit(main())
