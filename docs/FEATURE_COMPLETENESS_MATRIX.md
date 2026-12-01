# APEX Phase II feature completeness

The scope below describes the Phase II branch. The independent 56/100 baseline remains the latest assigned score.

| Area | State and evidence | Remaining work |
| --- | --- | --- |
| Homepage and season archive | Featured race, archive route, shareable season filters and links into real analysis workspaces. Three replayable races across three seasons. | Broader editorial coverage, season-wide calendars and lifecycle navigation. |
| Race weekends | Stories, clock-addressable moments, 60 real driver/team entries and 60 result rows across three races. Outcome tables honor the spoiler preference. | Full practice, qualifying, sprint and race weekend coverage, and a grid separate from qualification results. |
| Race Theater | One confirmed replay frame, bookmark per race, close-pair suggestion, event jumps, driver focus, battle and stints. | Customizable and broadcast-grade layouts, sustained-event narratives and richer highlighting. |
| Race Control and Pit Wall | Deep links preserve selected session and trace/telemetry workspace. Engineering panels share the replay frame. | Larger Race Control redesign, dedicated Pit Wall and sustained accessibility testing. |
| Circuit 3D | Original procedural cars and ribbon, Orbit/Top/Follow, documented XY quality and 2D recovery. | Licensed detailed models, surveyed physical geometry, authored scenery, LOD and physical-GPU comparison. |
| Strategy Lab | Regulated ranking separates verified tyre plans from unrestricted hypotheses. FIA checks for three simulated races and the 2025 Monaco rule. | Driver-by-driver stock, event prescriptions beyond registered races, mixed-weather pace validation, penalty and red-flag modeling, broader simulation validation. |
| Radio Center | Preserves All, Important and My Driver, links to confirmed replay, 288 metadata markers, operator-managed grant adapter. | Historical playback needs authorized media. Importance requires a permitted human-labeled evaluation set. |
| Telemetry Studio | 2,232 accepted laps covering 57 driver-session pairs. Select and compare eligible laps, inspect distance and segment deltas, stack throttle, brake and gear against one cursor. | Multi-event and qualifying telemetry comparison, improved distance geometry and physical device profiling. |
| Drivers, Teams and Championship | Per-race historical identities and constructor grouping, individual points from recorded results. | Standalone profiles, career history, full standings, points rule and classification coverage across seasons. |
| Race Intelligence and Research Lab | Existing qualifying, pace, overtake, DNA and reliability results remain visible. | Fan-facing synthesis, a redesigned research workspace, new as-of holdouts and calibration. No fresh model scores claimed in Phase II. |
| Data platform | Offline discovery over 495 cached sessions, eligible backfill request plan, normalized artifact QA, nine-row typed Parquet coverage inventory. | Execute selective backfills with retry/orchestration, scalable storage adapters and operational Postgres where justified, DuckDB integration, isolated Kafka replay proof of concept. |
| Live | Historical replay can feed the simulated-live path. | Production real-time provider, entitlements, ingest monitoring and distribution rights. |

## Local race coverage

| Race | Session key | Replay events | Location samples | Eligible drivers | Accepted / rejected telemetry laps | Radio markers | Playable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Monza 2025 | 9912 | 1,592 | 198,300 | 19/20 | 370 / 606 | 32 | 0 |
| Monaco 2023 | 9094 | 2,220 | 280,028 | 20/20 | 1,165 / 351 | 195 | 0 |
| São Paulo 2024 | 9636 | 1,842 | 321,094 | 18/20 | 697 / 440 | 61 | 0 |

The raw cache provided car data for every listed driver in these races. A driver can have raw samples but no eligible lap. The existing lap builder rejects unusable timestamps, windows, and known pit-ins. Monaco has no pit-resource coverage, so its lap library cannot apply the explicit pit lookup. São Paulo driver #23 has no valid map sample. Radio is historical metadata from OpenF1, with no authorization grants or measured audio durations. Local cache, Parquet and replay artifacts are git-ignored. See [data architecture and reconstruction](DATA_PLATFORM_ARCHITECTURE.md) and [radio data coverage](TEAM_RADIO_DATA_COVERAGE.md).
