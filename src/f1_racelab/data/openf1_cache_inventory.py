"""Discover cached OpenF1 sessions and print an offline backfill plan."""

from __future__ import annotations

import argparse
import json
from collections import Counter
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from f1_racelab.data.openf1_qualifying import RAW_ROOT, cache_address
from f1_racelab.session.catalog import PACK_ROOT, SESSIONS
from f1_racelab.session.openf1_replay import _prior_optional_absence

REPLAY_RESOURCES = (
    "sessions", "drivers", "position", "laps", "stints",
    "race_control", "intervals", "session_result", "pit", "weather",
)
SESSION_RESOURCES = (*REPLAY_RESOURCES, "team_radio")
DRIVER_RESOURCES = ("location", "car_data")
CacheStatus = Literal["present_unchecked", "validated", "missing", "invalid", "known_absent"]


class CachedSession(BaseModel):
    model_config = ConfigDict(frozen=True)

    session_key: int = Field(gt=0)
    meeting_key: int = Field(gt=0)
    year: int
    session_type: str
    session_name: str
    date_start: AwareDatetime
    date_end: AwareDatetime
    is_cancelled: bool = False


@dataclass(frozen=True)
class Resource:
    endpoint: str
    params: dict[str, int | str]
    status: CacheStatus
    cache_path: str
    resource: str

    @property
    def requires_backfill(self) -> bool:
        return self.status in {"missing", "invalid"}


def _json_rows(path: Path) -> list[dict]:
    rows = json.loads(path.read_bytes())
    if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
        raise TypeError("Expected a JSON list of objects")
    return rows


def discover_sessions(cache_root: Path) -> tuple[list[CachedSession], list[str]]:
    """Deduplicate year-, meeting- and session-scoped snapshots by provider key."""
    sessions: dict[int, set[CachedSession]] = {}
    issues: list[str] = []
    for path in sorted((cache_root / "sessions").glob("*.json")):
        try:
            rows = _json_rows(path)
        except (OSError, ValueError, TypeError):
            issues.append(f"sessions/{path.name}: unreadable session snapshot")
            continue
        for index, row in enumerate(rows):
            try:
                session = CachedSession.model_validate(row)
                if session.date_end <= session.date_start:
                    raise ValueError("Session ends before it starts")
            except ValueError:
                issues.append(f"sessions/{path.name}: invalid session row {index + 1}")
                continue
            sessions.setdefault(session.session_key, set()).add(session)
    found: list[CachedSession] = []
    for key, candidates in sorted(sessions.items()):
        if len(candidates) != 1:
            issues.append(f"session_key={key}: conflicting cached session records")
        else:
            found.extend(candidates)
    return sorted(found, key=lambda row: (row.date_start, row.session_key)), issues


def _resource(
    cache_root: Path, session: CachedSession, endpoint: str,
    *, driver_number: int | None = None, known_absence: set[str],
) -> tuple[Resource, list[dict]]:
    params: dict[str, int | str] = {"session_key": session.session_key}
    if driver_number is not None:
        params["driver_number"] = driver_number
    identity, name = cache_address(endpoint, params)
    relative_path = Path(endpoint) / name
    path = cache_root / relative_path
    rows: list[dict] = []
    status: CacheStatus = "missing"
    try:
        if path.stat().st_size == 0 or not path.is_file():
            status = "invalid"
        elif endpoint not in {"sessions", "drivers"}:
            status = "present_unchecked"
        else:
            rows = _json_rows(path)
            if not all(row.get("session_key") == session.session_key and
                       row.get("meeting_key") == session.meeting_key for row in rows):
                raise ValueError("Foreign session or meeting")
            if endpoint == "sessions":
                if len(rows) != 1 or CachedSession.model_validate(rows[0]) != session:
                    raise ValueError("Session query disagrees with cached catalogue")
            else:
                drivers = [row.get("driver_number") for row in rows]
                if (len(drivers) < 2 or any(type(number) is not int or number <= 0
                                           for number in drivers)
                        or len(set(drivers)) != len(drivers)):
                    raise ValueError("Invalid driver roster")
            status = "validated"
    except FileNotFoundError:
        status = "known_absent" if endpoint in known_absence else "missing"
    except (OSError, ValueError, TypeError):
        status = "invalid"
    return Resource(endpoint, params, status, relative_path.as_posix(), identity), rows


def inventory(
    cache_root: Path, processed_root: Path, *,
    through: datetime | None, queue_limit: int, seasons: set[int] | None = None,
    session_keys: set[int] | None = None, endpoints: set[str] | None = None,
) -> dict:
    """Report exact-query cache coverage, with a bounded plan for completed races."""
    sessions, issues = discover_sessions(cache_root)
    specs = {spec.session_key: spec for spec in SESSIONS.values()}
    rows = []
    queue: list[dict] = []
    eligible_requests = 0
    eligible_races_without_roster = 0
    summaries: dict[int, dict] = {}
    for session in reversed(sessions):
        key = session.session_key
        if seasons and session.year not in seasons or session_keys and key not in session_keys:
            continue
        known_absence: set[str] = set()
        spec = specs.get(key)
        if spec:
            try:
                absence, _ = _prior_optional_absence(
                    processed_root / "replay_packs" / spec.pack_path.name, spec
                )
                known_absence.update(absence)
            except (OSError, ValueError, AttributeError, KeyError, TypeError):
                issues.append(f"session_key={key}: unreadable or mismatched replay absence evidence")

        resources: list[Resource] = []
        driver_numbers: list[int] = []
        for endpoint in SESSION_RESOURCES:
            resource, raw = _resource(
                cache_root, session, endpoint, known_absence=known_absence
            )
            resources.append(resource)
            if endpoint == "drivers" and resource.status == "validated":
                driver_numbers = sorted(row["driver_number"] for row in raw)
        for endpoint in DRIVER_RESOURCES:
            resources.extend(
                _resource(cache_root, session, endpoint,
                          driver_number=number, known_absence=known_absence)[0]
                for number in driver_numbers
            )

        core = [r for r in resources if r.endpoint in (*REPLAY_RESOURCES, "location")]
        core_missing = sum(r.requires_backfill for r in core)
        replay_candidate = session.session_name == "Race" and not session.is_cancelled
        elapsed = through is not None and session.date_end <= through
        summary = summaries.setdefault(session.year, {
            "sessions": 0, "cancelled": 0, "session_types": Counter(),
            "session_names": Counter(), "resource_status": {}, "core_cache_candidates": 0,
        })
        summary["sessions"] += 1
        summary["cancelled"] += int(session.is_cancelled)
        summary["session_types"][session.session_type] += 1
        summary["session_names"][session.session_name] += 1
        core_cache_candidate = replay_candidate and core_missing == 0
        summary["core_cache_candidates"] += int(core_cache_candidate)

        row = session.model_dump(mode="json")
        row.update({
            "apex_replay_slug": spec.slug if spec else None,
            "driver_roster_size": len(driver_numbers) if driver_numbers else None,
            "core_cache_candidate": core_cache_candidate,
            "core_requests_missing_or_invalid": core_missing,
            "resources": {},
        })
        for endpoint in (*SESSION_RESOURCES, *DRIVER_RESOURCES):
            statuses = Counter(r.status for r in resources if r.endpoint == endpoint)
            row["resources"][endpoint] = dict(sorted(statuses.items())) if statuses else None
            summary["resource_status"].setdefault(endpoint, Counter()).update(statuses)
        rows.append(row)

        if elapsed and replay_candidate:
            eligible_races_without_roster += int(not driver_numbers)
            for resource in resources:
                if not resource.requires_backfill or endpoints and resource.endpoint not in endpoints:
                    continue
                eligible_requests += 1
                if len(queue) < queue_limit:
                    queue.append({
                        "season": session.year,
                        "session_key": key,
                        "session_name": session.session_name,
                        "endpoint": resource.endpoint,
                        "params": resource.params,
                        "resource": resource.resource,
                        "cache_path": resource.cache_path,
                        "status": resource.status,
                    })
    return {
        "schema_version": 1,
        "through": through.isoformat() if through else None,
        "seasons": dict(sorted(summaries.items())),
        "sessions": rows,
        "issues": issues,
        "backfill": {
            "requests": queue,
            "eligible_requests_with_known_parameters": eligible_requests,
            "eligible_races_without_valid_driver_roster": eligible_races_without_roster,
            "limit": queue_limit,
        },
    }


def _cutoff(value: str) -> datetime:
    try:
        moment = datetime.fromisoformat(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("Expected an ISO 8601 timestamp") from exc
    if moment.tzinfo is None:
        raise argparse.ArgumentTypeError("Expected an explicit timezone offset")
    return moment


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache-root", type=Path, default=RAW_ROOT)
    parser.add_argument("--processed-root", type=Path, default=PACK_ROOT.parent)
    parser.add_argument("--season", action="append", type=int)
    parser.add_argument("--session-key", action="append", type=int)
    parser.add_argument("--resource", action="append", choices=(*SESSION_RESOURCES, *DRIVER_RESOURCES))
    parser.add_argument("--through", type=_cutoff, help="UTC-aware completion cutoff for the queue")
    parser.add_argument("--limit", type=int, default=25)
    args = parser.parse_args()
    if args.limit < 0:
        parser.error("--limit must be nonnegative")
    report = inventory(
        args.cache_root, args.processed_root, through=args.through, queue_limit=args.limit,
        seasons=set(args.season or ()), session_keys=set(args.session_key or ()),
        endpoints=set(args.resource or ()),
    )
    print(json.dumps(report, indent=2, sort_keys=True))
    return int(not report["sessions"] or bool(report["issues"]))


if __name__ == "__main__":
    raise SystemExit(main())
