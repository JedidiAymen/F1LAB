# APEX visual and verification review

## Rendered evidence

The baseline is the exact workstation commit `8aec1a2`. It predates the archive, race story, fan replay and Radio Center. Both desktop and mobile captures use Chromium with reduced motion, and the after set runs against the built Vite preview. The [baseline observations](images/apex/before/observations.json) record 41 px of overflow in mobile Prediction Lab. The [after observations](images/apex/after/observations.json) record zero capture errors and zero document overflow at the captured viewports.

| Workspace | Baseline 1440 | APEX 1440 | Baseline 390 | APEX 390 |
| --- | --- | --- | --- | --- |
| Archive | — | [Desktop](images/apex/after/discovery-desktop.webp) | — | [Mobile](images/apex/after/discovery-mobile.webp) |
| Race story | — | [Desktop](images/apex/after/race-story-desktop.webp) | — | [Mobile](images/apex/after/race-story-mobile.webp) |
| Fan replay | — | [Desktop](images/apex/after/fan-replay-desktop.webp) | — | [Mobile](images/apex/after/fan-replay-mobile.webp) |
| Race Control | [Desktop](images/apex/before/control-desktop.webp) | [Desktop](images/apex/after/control-desktop.webp) | [Mobile](images/apex/before/control-mobile.webp) | [Mobile](images/apex/after/control-mobile.webp) |
| 3D orbit | — | [Desktop](images/apex/after/orbit-desktop.webp) | — | [Mobile](images/apex/after/orbit-mobile.webp) |
| Telemetry | [Desktop](images/apex/before/telemetry-desktop.webp) | [Desktop](images/apex/after/telemetry-desktop.webp) | [Mobile](images/apex/before/telemetry-mobile.webp) | [Mobile](images/apex/after/telemetry-mobile.webp) |
| Strategy Lab | [Desktop](images/apex/before/strategy-desktop.webp) | [Desktop](images/apex/after/strategy-desktop.webp) | [Mobile](images/apex/before/strategy-mobile.webp) | [Mobile](images/apex/after/strategy-mobile.webp) |
| What-If Lab | [Desktop](images/apex/before/counterfactual-desktop.webp) | [Desktop](images/apex/after/counterfactual-desktop.webp) | [Mobile](images/apex/before/counterfactual-mobile.webp) | [Mobile](images/apex/after/counterfactual-mobile.webp) |
| Prediction Lab | [Desktop](images/apex/before/prediction-desktop.webp) | [Desktop](images/apex/after/prediction-desktop.webp) | [Mobile](images/apex/before/prediction-mobile.webp) | [Mobile](images/apex/after/prediction-mobile.webp) |
| Race Pace | [Desktop](images/apex/before/pace-desktop.webp) | [Desktop](images/apex/after/pace-desktop.webp) | [Mobile](images/apex/before/pace-mobile.webp) | [Mobile](images/apex/after/pace-mobile.webp) |
| Driver DNA | [Desktop](images/apex/before/driver-dna-desktop.webp) | [Desktop](images/apex/after/driver-dna-desktop.webp) | [Mobile](images/apex/before/driver-dna-mobile.webp) | [Mobile](images/apex/after/driver-dna-mobile.webp) |
| Overtake Intelligence | [Desktop](images/apex/before/overtakes-desktop.webp) | [Desktop](images/apex/after/overtakes-desktop.webp) | [Mobile](images/apex/before/overtakes-mobile.webp) | [Mobile](images/apex/after/overtakes-mobile.webp) |
| Research and reliability | [Desktop](images/apex/before/reliability-desktop.webp) | [Desktop](images/apex/after/reliability-desktop.webp) | [Mobile](images/apex/before/reliability-mobile.webp) | [Mobile](images/apex/after/reliability-mobile.webp) |
| Forecast Debug Agent | [Desktop](images/apex/before/forecast-agent-desktop.webp) | [Desktop](images/apex/after/forecast-agent-desktop.webp) | [Mobile](images/apex/before/forecast-agent-mobile.webp) | [Mobile](images/apex/after/forecast-agent-mobile.webp) |
| Paired agent study | [Desktop](images/apex/before/paired-agent-desktop.webp) | [Desktop](images/apex/after/paired-agent-desktop.webp) | [Mobile](images/apex/before/paired-agent-mobile.webp) | [Mobile](images/apex/after/paired-agent-mobile.webp) |
| Radio Center | — | [Desktop](images/apex/after/radio-desktop.webp) | — | [Mobile](images/apex/after/radio-mobile.webp) |

After the first browser pass, the archive was shortened to expose more of the race cards, and its circuit inset shrank to uncover the car. The map now rotates a tall driving trace by 90° when the viewport is wide. Cars, heading and trails share the same projection. Prediction’s mobile table uses local scrolling, with visible units and separate eligible and official ranks. Radio removes repeated routine explanations and keeps contextual evidence on relevant rows. The capture script waits for workspace headings so a lazy skeleton cannot silently pass visual review.

Capture against a locally running app with `node apps/web/scripts/capture-apex.cjs data/processed/apex-review after`. Set `F1LAB_REVIEW_URL` to use a different port. The before set uses the same script with `before` on the baseline source.

## Performance

The [benchmark output](evidence/apex/replay-performance.json) covers one four-second 1× playback window per real replay in headless Chromium 156, Playwright 1.64.1 and Node 22.23.2. This uses the production build served locally and a 1440×1000 viewport on an i7-13650HX. The benchmark was repaired for the archive route and monitors the default track workspace’s active panels.

| Session | State request p95 | Longest seek to synced DOM | rAF interval p95 | JS heap after sample | Unsynced frames |
| --- | ---: | ---: | ---: | ---: | ---: |
| Monza | 8.4 ms | 111.1 ms | 16.8 ms | 12.2 MiB | 0 |
| Monaco | 8.1 ms | 65.8 ms | 16.7 ms | 15.3 MiB | 0 |
| São Paulo | 6.2 ms | 54.9 ms | 16.7 ms | 24.1 MiB | 0 |

The samples delivered 59.7–59.9 rAF callbacks per second and recorded zero browser long tasks. rAF cadence measures scheduling in headless Chromium. GPU paint rate, physical phone performance, loaded-media memory and long-duration memory remain unmeasured. The development-server run had slower scheduling and higher heap values. A production rerun caught a permissive pause sync indicator, so the app now checks the exact millisecond-precision request before reporting synchronization.

The archive entry, replay, research and 3D have separate JS chunks. Vite reports remaining chunks larger than 500 kB before compression. The optional WebGL chunk is about 248 kB gzip and browser regression verifies it loads only on request.

## Coverage boundaries

- The three race packs use provider-derived geometry. On-map sector boundaries, named corners, pit lane, real circuit elevation and surveyed dimensions are unavailable.
- Radio verification combines historical metadata with generated audio fixtures. The published historical records have no verified playable media rights. See [radio coverage](TEAM_RADIO_DATA_COVERAGE.md) and [classification method](RADIO_INTELLIGENCE.md).
- Reduced-motion and keyboard behaviors are exercised in Chromium. Visual snapshots are inspection artifacts. No pixel-diff threshold, screen-reader certification or physical phone run is claimed.
- Research and strategy results are inherited. The presentation introduces no new training, validation or reliability conclusions.

## Accessibility observations

Selected palette pairs meet the 4.5:1 AA target for normal-sized text. Off-white on asphalt measures 18.06:1, muted text on carbon 8.90:1, and asphalt text on racing red 5.44:1. The lighter red used for small labels on carbon measures 7.37:1. These are token measurements. Team colors used as visual markers have text labels next to them.

## Interaction evidence

- [Strategy results on desktop](images/apex/after/strategy-results-desktop.webp) and [mobile](images/apex/after/strategy-results-mobile.webp) show the simulated stint strips. [What-If results on desktop](images/apex/after/counterfactual-results-desktop.webp) and [mobile](images/apex/after/counterfactual-results-mobile.webp) show the timing source and compound for the selected lap.
- [Radio overlay on desktop](images/apex/after/authorized-radio-fixture-desktop.webp) and [mobile](images/apex/after/authorized-radio-fixture-mobile.webp) are generated-WAV browser fixtures aligned to real Monza replay. The timestamp, audio and playback permission in the fixture are synthetic. No historical audio was played.
- The independent review flagged mobile Strategy tab overlap, a premature What-If capture, a clipped radio filter, unclear zero playable messaging and a telemetry axis collision. The updated screenshots show wrapped tabs, loaded What-If results, a two-column radio filter grid with a short permission explanation, and separate telemetry axis labeling. The lead also fixed the mobile canvas after observing that it rendered at only 150 px tall. [Agent review](APEX_AGENT_EXECUTION.md)

## Verification summary

Frontend lint and production TypeScript build pass. The final production-preview run passed 30 frontend unit tests and all 35 Chromium tests. [Browser test list](evidence/apex/chromium-checks.txt) The Python suite passed 279 tests with 11 optional-dependency skips. Browser tests cover six target viewport widths, keyboard seeking, reduced motion and missing WebGL, three real race packs, preserved replay and driver state, and generated-fixture radio playback, seeking and spoiler suppression. The known Vite bundle warning and exact commands are in [test evidence](TEST_EVIDENCE.md).

## Phase II follow-up

The independent assessment assigned 56/100 to the APEX checkpoint. The follow-up reproduces the strategy defect, corrects the gate in the optimizer and API, and records the implemented vertical slices and their limits. The screenshots and benchmarks above remain evidence for the original implementation. See [Phase II](APEX_PHASE_II.md), [sporting regulations](SPORTING_REGULATIONS.md), and [feature completeness](FEATURE_COMPLETENESS_MATRIX.md).
