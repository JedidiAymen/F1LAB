# Historical team radio index

The local builder reads each catalogued OpenF1 race's complete published JSON index and joins its driver numbers and UTC timestamps to the corresponding replay pack. The API reads the resulting local manifest. Opening the radio drawer makes zero upstream requests. Baseline source commit was `b3db112d9d3f32f1be76d1f125aac6a962259ba4`.

## Reproduction

Run from the repository root with the historical replay packs installed. Each pack can be built with `python -m f1_racelab.session.openf1_replay --session SLUG`.

```sh
.venv/bin/python -m f1_racelab.session.team_radio
.venv/bin/python -m f1_racelab.session.team_radio --offline
.venv/bin/pytest -q tests/test_team_radio.py tests/test_openf1_offline.py
.venv/bin/ruff check src/f1_racelab/session/team_radio.py tests/test_team_radio.py
```

Pass `--session monaco-2023` to build one race. The shared OpenF1 client caches exact response bytes in ignored `data/raw/openf1/team_radio/`, checks for a JSON list, spaces requests by at least 2.1 seconds and retries transport errors, 429s and selected server errors up to five attempts. The builder writes one versioned JSON document per slug under ignored `data/processed/team_radio/` with a temporary file and atomic replacement. A failed refresh preserves the previous usable manifest, reports the failure and returns a nonzero exit. Without a previous usable manifest it records the failure for the API. Historical cache entries are reused until the operator supplies new source bytes.

## Clock and identity

`session/team_radio.py::build_manifest` checks replay slug, provider session identity and clock origin against the catalogue. It validates each row's meeting, session, driver and timezone-aware observation time. Session seconds equal the provider UTC timestamp minus the replay UTC origin. Negative and post-replay values are retained for catalogue completeness. The API gives the original UTC time and signed seconds. Timestamp accuracy describes the provider's published marker. The audio start offset is unknown.

Stable IDs hash the session key, driver, normalized UTC timestamp and checked source recording path. Distinct paths at the same time can identify different clips. Duplicates and invalid rows are counted. Results are ordered by seconds then ID. A missing driver roster entry retains its number. `source_sha256` fingerprints the provider response bytes.

## API

`GET /api/v1/replay/{slug}/radio` returns schema version 1, slug, session key, origin, source and hash, status, coverage and events. The Pydantic models in `src/f1_racelab/session/team_radio.py` define the wire types. Each event contains identity, roster details, clock fields, availability, nullable duration and URL, estimated importance, category, reason and related replay event ID/time.

| Condition | API result |
|---|---|
| Valid cached events | available, counted rows/drivers/duplicates/rejections |
| Provider returned an empty list | empty, published_rows 0 |
| Missing or corrupt manifest | unavailable, unknown provider count and specific reason |
| All published records invalid | unavailable, actual provider and rejected counts |
| Access denied or network error on initial build | unavailable, provider HTTP status or transport reason |
| Unknown replay slug | HTTP 404 |

An official static MP3 path is recognized only as a reference. No playback permission was established for these records. `recording_url` and duration are null. The adapter never requests media, probes recording URLs or creates transcripts. Official platform sharing rules and FastF1 source findings are recorded in [the coverage audit](TEAM_RADIO_DATA_COVERAGE.md).

## Browser playback

`ReplayWorkspace.tsx` provides the active session, time, play state, rate, seek revision, focus and favorite to `useRadio`. The frontend keeps one authorized audio element and one pending queue. Manual playback runs at natural speed. Queue ordering considers favorite, selected driver and importance preferences. Automatic radio is opt-in, suspends above 2×, and drops queued entries more than 15 replay seconds old. Explicit seeks and session changes clear active media and pending entries. Moving between Radio Center and Race Control preserves the player and driver. Strategy and Research close the audio UI and stop its playback.

The browser validates the feed with Zod and requires an explicitly playable event plus a supported media URL. A recording reference appearing in the provider index does not change availability. Media integration remains covered by generated WAV fixtures while these races remain metadata-only.

## Direct playback of the published clips

Added 2026-12-31 at the owner's request. With `F1LAB_PROVIDER_RADIO=1` the API marks clips playable and passes on the address OpenF1 publishes. The listener's browser then plays the file from Formula 1's own server. F1LAB does not download, store, relay, transcribe or analyse the audio, and only addresses on `livetiming.formula1.com` with a verified metadata hash are accepted.

The flag is **off by default**. Permission to use this audio in an app has not been established, so keep it to personal, local use and do not switch it on for a public deployment without rights. Clips can disappear, and the published set is a small selection of the race's radio. Lap and position shown beside a message come from the replay.

Live radio offers Off, My driver and Everyone, and plays messages when the replay reaches them.

## Authorized media catalog

Set `F1LAB_RADIO_MEDIA_CATALOG` to a local JSON catalog only when its playback rights cover every caller of the current API. The local replay endpoint has no per-viewer entitlement service. Each version-1 grant contains `slug`, `session_key`, `metadata_sha256` (the feed's `source_sha256`), `event_id`, `rights_reference`, `scope` set to `f1lab_browser_playback`, `expires_at` (timezone-aware), `recording_url` (HTTPS), and positive `duration_seconds`. The operator obtains and records the license separately. A catalog entry makes an authorization assertion, and the adapter validates its scope and identity before attaching playback metadata.

The API evaluates grants per request, keeps rights references private, and uses `Cache-Control: no-store`. Media is streamed by the browser from the configured source. The API leaves media access control and URL expiry with that source, which matters because a URL already delivered to a client cannot be recalled. A direct file from an F1 TV subscription is outside this workflow. A licensed rights-holder feed or a separately authorized recording is required. No catalog of real grants is present. [F1 TV Subscription Terms, sections 8–9](https://www.formula1.com/en/information/f1-tv-subscription-terms.384sQqjslhQ2Rhm1LdKgfD)
