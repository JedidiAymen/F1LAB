"""Publish reproducible race classification from cached OpenF1 result rows."""
from __future__ import annotations

from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from f1_racelab.data.openf1_qualifying import OpenF1Client
from f1_racelab.session.catalog import PACK_ROOT, SESSIONS, ReplaySpec

CLASSIFICATION_ROOT = PACK_ROOT.parent / "race_classification"


class RaceResult(BaseModel):
    driver_number: int = Field(gt=0)
    position: int | None = Field(ge=1)
    number_of_laps: int | None = Field(ge=0)
    points: float = Field(ge=0, allow_inf_nan=False)
    dnf: bool
    dns: bool
    dsq: bool


class RaceClassification(BaseModel):
    schema_version: Literal[1] = 1
    source: Literal["OpenF1 v1"] = "OpenF1 v1"
    source_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    slug: str
    session_key: int
    meeting_key: int
    results: list[RaceResult] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_identities(self) -> RaceClassification:
        numbers = {row.driver_number for row in self.results}
        positions = [row.position for row in self.results if row.position is not None]
        if len(numbers) != len(self.results) or len(positions) != len(set(positions)):
            raise ValueError("Classification contains duplicate drivers or positions.")
        return self


def build_classification(spec: ReplaySpec, client: OpenF1Client) -> RaceClassification:
    rows = client.get("session_result", session_key=spec.session_key)
    if any(row.get("session_key") != spec.session_key or row.get("meeting_key") != spec.meeting_key for row in rows):
        raise ValueError("Classification source has mismatched session or meeting identity.")
    results = sorted((RaceResult.model_validate(row) for row in rows),
                     key=lambda row: (row.position is None, row.position or 0, row.driver_number))
    return RaceClassification(
        slug=spec.slug, session_key=spec.session_key, meeting_key=spec.meeting_key,
        source_sha256=client.hashes[f"session_result?session_key={spec.session_key}"], results=results,
    )


def read_classification(spec: ReplaySpec, root: Path) -> RaceClassification:
    result = RaceClassification.model_validate_json((root / f"{spec.slug}.json").read_bytes())
    if (result.slug, result.session_key, result.meeting_key) != (spec.slug, spec.session_key, spec.meeting_key):
        raise ValueError("Classification artifact has mismatched identity.")
    return result


def main() -> None:
    CLASSIFICATION_ROOT.mkdir(parents=True, exist_ok=True)
    with OpenF1Client(offline=True) as client:
        for spec in SESSIONS.values():
            result = build_classification(spec, client)
            with NamedTemporaryFile(mode="w", dir=CLASSIFICATION_ROOT, delete=False) as temporary:
                temporary.write(result.model_dump_json(indent=2) + "\n")
            Path(temporary.name).replace(CLASSIFICATION_ROOT / f"{spec.slug}.json")
            print(f"{spec.slug}: {len(result.results)} results, {result.source_sha256}")


if __name__ == "__main__":
    main()
