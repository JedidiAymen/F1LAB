# APEX Phase II

Starting checkpoint `b3166dc514133140b5c98440d215c8e8f110c57e` on `feat/apex-experience`. Phase II uses `feat/apex-phase-ii`. The owner's independent 56/100 is the starting score. A new score requires independent assessment.

## Critical audit and order

1. The initial search timed candidates before checking FIA eligibility. Zero-stop and same-compound dry runs could top the Monza ranking. Resolve this before shipping further strategy recommendations.
2. The cover and race cards give the homepage a distinct look, but navigating beyond those cards requires guessing which workbench contains a feature. Existing real data supports an archive with season filters and clear links into race stories and analysis.
3. The replay audit found mixed use of requested and committed time. Resolve that dependency before introducing time-sensitive fan features.
4. Track geometry is source-derived and approximate. The 3D view snaps cars to the centerline and original review screenshots show that selection is hard to read. Investigate camera, lighting and quality cues before changing geometry.
5. The local library covers three races, 258 telemetry laps for six driver-session pairs and 288 radio markers. No authorized audio is present. Data distribution and playable media depend on source rights. See [coverage matrix](FEATURE_COMPLETENESS_MATRIX.md).

## Homepage and archive design explorations

**Editorial cover and race ledger** uses the existing original cover image above a dated programme of races. Narrow Barlow headings distinguish the race name and season, while Geist keeps filters and capability labels readable. A separate archive exposes shareable season filters and preserves unavailable entries. The cover gives way quickly to actual race choices. This direction fits the verified three-race catalogue without overstating its breadth.

**Circuit atlas** groups weekends by source-derived outlines in a grid. It visualizes geometry differences directly, but large shapes compete with race names and imply atlas coverage even when packs are missing. Reserve this visual pattern for future circuit browsing.

**Event-first pit wall** starts with timing and session data in a compact grid. It makes sense within Race Control, where a race has already been selected. Starting visitors there would skip the archive and editorial context.

The chosen layout uses near-black asphalt `#090b0e`, surface `#15181e`, race red `#ff3434`, ink `#f4f5f7` and pale silver `#b0b8c5`. The date column and horizontal rules echo a printed meeting programme. Preserve one dominant photograph and use only the source circuit geometry as the secondary visual.

## Implementation and evidence

- Sporting checks apply before timing and default ranking. Explicit Compare, Monte Carlo and unrestricted search show the disposition of every result. [Sporting rules](SPORTING_REGULATIONS.md)
- Race weekends expose recorded classifications and driver/team identities where cached artifacts exist. The archive's filters persist in the URL. There are 20 result rows for each of the three events. [Feature scope](FEATURE_COMPLETENESS_MATRIX.md)
- Race Theater uses the confirmed time for spoiler filtering, radio, animation seeks, strategy forks and close-pair suggestions. Monza at 4055.629 s suggests Tsunoda and Lawson at 0.831 s when flag status is unconfirmed. [Race Theater](RACE_THEATER.md)
- The 3D scene keeps source XY positions, estimates headings and exposes an optional follow camera. Circuit width, relief and car shapes are schematic. [Circuit architecture](CIRCUIT_3D_ARCHITECTURE.md)
- The local data pipeline found 495 OpenF1 session records and produced a validated Parquet replay coverage inventory. The offline telemetry rebuild expanded from 258 valid laps to 2,232. [Data platform](DATA_PLATFORM_ARCHITECTURE.md)
- The Radio Center uses existing metadata and receives media only from an explicit, unexpired local operator grant matched to the exact source digest and event. There are zero real grants. [Radio architecture](TEAM_RADIO_ARCHITECTURE.md)

## Agent contributions

The lead implemented the strategy gate, API contracts, archive and race weekend views, telemetry stack, local telemetry backfill and media authorization. The experience agent audited the original visual layouts and implemented replay frame consistency, bookmarks and close-pair following. The circuit agent delivered the 3D implementation, lazy-load recovery and spatial-quality review. The data agent produced the offline replay inventory and historical discovery with bounded request planning. Contributors shared the Phase II branch with separate file ownership. See [test evidence](TEST_EVIDENCE.md) for integrated and per-slice commands.

## Running product evidence

The capture run used normal motion and verified no horizontal document overflow at 360, 390, 768, 1280, 1440 and 1920 pixels. The two recordings show archive navigation, a saved race moment, playback and pause, strategy ranking, synchronized telemetry and selecting the 3D Follow camera. The original captures and WebM recordings live in the ignored `data/processed/apex-phase-ii/browser-checked/` directory. The MP4 exports preserve interaction timing.

| Workspace | 390 px | 1440 px |
| --- | --- | --- |
| Homepage | [Screenshot](images/apex-phase-ii/homepage-390.webp) | [Screenshot](images/apex-phase-ii/homepage-1440.webp) |
| Season archive | [Screenshot](images/apex-phase-ii/archive-390.webp) | [Screenshot](images/apex-phase-ii/archive-1440.webp) |
| Race Theater | [Screenshot](images/apex-phase-ii/theater-390.webp) | [Screenshot](images/apex-phase-ii/theater-1440.webp) |
| 3D Follow | [Screenshot](images/apex-phase-ii/follow-390.webp) | [Screenshot](images/apex-phase-ii/follow-1440.webp) |
| Telemetry | [Screenshot](images/apex-phase-ii/telemetry-390.webp) | [Screenshot](images/apex-phase-ii/telemetry-1440.webp) |
| Strategy Lab | [Screenshot](images/apex-phase-ii/strategy-390.webp) | [Screenshot](images/apex-phase-ii/strategy-1440.webp) |
| Normal-motion interaction | [Recording](evidence/apex-phase-ii/interaction-390.mp4) | [Recording](evidence/apex-phase-ii/interaction-1440.mp4) |

[Viewport observations](evidence/apex-phase-ii/viewport-observations.json) · [Chromium results](evidence/apex-phase-ii/chromium-checks.txt) · [Benchmark and reproduction](TEST_EVIDENCE.md)

The experience reviewer also compared normal-motion frames and settled screenshots at both widths. The review identified the fixed transport covering the bottom of the 2D circuit at 1440 px and map controls covering the selected label at 390 px. The follow-up sized the 2D map to the available desktop height and separated map tools from the drawing surface. The remaining design work includes more first-viewport race context on small screens and a richer editorial treatment of research and engineering workspaces.
