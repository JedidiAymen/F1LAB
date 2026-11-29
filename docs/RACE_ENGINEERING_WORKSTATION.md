# Race engineering workstation

The Race Control view puts the selected session, circuit, timing and replay transport in one viewport. Track, Race trace and Compare laps use the same replay source and clock. Strategy and Research have their own navigation inside the same shell. Leaving Race Control pauses the clock and returning restores the selected driver and time.

| Layout | Screenshot |
|---|---|
| Race Control at 1440 × 900 | [Monza desktop](images/race-desk-1440.png) |
| Race Control at 1280 × 800 | [Monza laptop](images/race-desk-1280.png) |
| Race Control at 390 × 844 | [Monza mobile](images/race-desk-390.png) |
| Pit strategy result | [Desktop](images/race-desk-fork-1440.png) · [Mobile](images/race-desk-fork-390.png) |

## Reproduce the Monza pit decision

1. Run `.venv/bin/uvicorn f1_racelab.api:app --host 127.0.0.1 --port 8011`.
2. From `apps/web`, run `F1LAB_API_URL=http://127.0.0.1:8011 npm run dev -- --host 127.0.0.1` and open the URL Vite prints.
3. Choose the 2025 Italian Grand Prix, select VER and seek near 00:51:04 session time. The replay pack must be present. The offline pack reproduction is in [Replay 2025 Monza](REPLAY_2025_MONZA.md).
4. Select **Fork strategy here**. The preview resolves source event `openf1:9912:lap:620` at 3044.230 s, the estimated timestamp for completion of lap 34. The starting state is medium tyres with 34 laps used.
5. Leave the defaults at lap 36 and hard tyres. Select **Simulate stop**. The simulated stop appears on lap 36 and the source records a stop on lap 37. Press Escape to close the fork and return to the same paused time.

The compared window is laps 35–39. The model produces a cumulative simulated-minus-recorded difference of **−5.091 s** by the end of lap 39. The value describes this reconstructed scenario. The Monza coefficients include measurements from this race. The model assumes dry green-flag running and clean air with a fixed pit loss and fuel burn. The recorded pit event is attached to its provider lap while pit-lane traversal can affect more than one recorded lap duration.

## Data flow and design

- `GET /api/v1/replay/{slug}/strategy-fork` takes `driver_id` and session-relative `seconds`. The server resolves the latest lap completion at the cutoff from `ReplaySource` and reads the canonical tyre state at its event time. An unsupported or unavailable state produces an explanatory 404, 409 or 422.
- `POST /api/v1/replay/{slug}/strategy-fork` adds `pit_lap` and dry `compound`. Evaluate at most five laps beginning after the fork, first using the next one-based tyre lap, then resetting it to one on the lap after the simulated stop. Lap time in seconds is the existing base pace plus the fuel and tyre terms, plus modeled pit loss on the chosen stop lap. Later source observations go only into the recorded result. A missing duration leaves a visible gap and suppresses cumulative deltas from that point forward.
- The map fits its viewport using one aspect-preserving projection for circuit, cars and trails. Source coordinates and interpolated positions retain their quality labels. The same replay clock backs the timeline’s flags and recorded-stop markers, Race trace, and the distance cursor.
- Compare laps includes an optional distance-window inspector adapted from local branch commit `5fb3d0e3dc718ec06fa68be4f3b169e8f50ef8c1`. It uses shared data-grid windows and shows the delta change across the selected range. These windows are estimated distances and carry no surveyed corner metadata.
- The standalone What-If workspace compares two simulations. It marks missing historical-prefix lap timing filled by its baseline as estimated. The replay-led comparison uses recorded lap durational data verbatim.

References consulted for interaction patterns include the timeline and linked displays in [ATLAS Viewer](https://docs.atlas.mclarenapplied.com/introduction/course/viewer-model/), the variance plot and linked cursors in [MoTeC i2](https://www.motec.com.au/products/I2), and the track/timing/message navigation in [MultiViewer](https://multiviewer.io/). F1LAB uses its own layout and source-derived circuit. The local replay provenance and upstream OpenF1 data terms are recorded in [Replay 2025 Monza](REPLAY_2025_MONZA.md) and [Reference repos](REFERENCE_REPOS.md). No upstream product artwork, interfaces or code were imported.
