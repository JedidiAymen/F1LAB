"""Attach explicitly authorized recordings to matching historical metadata."""
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
)

from f1_racelab.session.team_radio import (
    PlayableRadioEvent,
    RadioEvent,
    RadioManifest,
    RadioPlaybackManifest,
)


class RadioMediaGrant(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    slug: str
    session_key: int = Field(gt=0)
    metadata_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    event_id: str = Field(min_length=1)
    rights_reference: str = Field(min_length=1)
    scope: Literal["f1lab_browser_playback"]
    expires_at: AwareDatetime
    recording_url: str
    duration_seconds: float = Field(gt=0, allow_inf_nan=False)

    @field_validator("recording_url")
    @classmethod
    def require_https(cls, value: str) -> str:
        url = urlsplit(value)
        if (url.scheme != "https" or not url.hostname or url.username is not None
                or url.password is not None or "\\" in value or any(char.isspace() for char in value)):
            raise ValueError("A credential-free HTTPS playback URL is required.")
        return value


class RadioMediaCatalog(BaseModel):
    version: Literal[1]
    grants: list[RadioMediaGrant]


def attach_authorized_media(
    manifest: RadioManifest, catalog_path: Path | None, *, now: datetime | None = None
) -> RadioManifest | RadioPlaybackManifest:
    """Resolve operator-provisioned grants at request time. Never fetch media here."""
    if catalog_path is None or manifest.status != "available" or not manifest.source_sha256:
        return manifest
    try:
        catalog = RadioMediaCatalog.model_validate_json(catalog_path.read_bytes())
    except (OSError, ValidationError):
        return manifest
    now = now or datetime.now(UTC)
    active: dict[str, RadioMediaGrant] = {}
    duplicates = set()
    for grant in catalog.grants:
        if (grant.slug != manifest.slug or grant.session_key != manifest.session_key
                or grant.metadata_sha256 != manifest.source_sha256 or grant.expires_at <= now):
            continue
        if grant.event_id in active:
            duplicates.add(grant.event_id)
        active[grant.event_id] = grant

    events: list[RadioEvent | PlayableRadioEvent] = []
    for event in manifest.events:
        event_grant = active.get(event.id)
        if event_grant is None or event.id in duplicates:
            events.append(event)
            continue
        events.append(PlayableRadioEvent.model_validate({
            **event.model_dump(exclude={"recording_url", "duration_seconds", "availability"}),
            "availability": "playable",
            "recording_url": event_grant.recording_url,
            "duration_seconds": event_grant.duration_seconds,
        }))
    return RadioPlaybackManifest.model_validate({**manifest.model_dump(exclude={"events"}), "events": events})
