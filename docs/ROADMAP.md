# F1LAB implementation roadmap

Status is tied to evidence, not to code existing in the tree. The locked scope
is in `SOL61_MASTER_EXECUTION.md`; this page tracks execution.

| Gate | State on 2026-10-16 | Proof needed next |
|---|---|---|
| Season hub and race reports | Working for 93 races, 2023 to 2026 | Driver career pages; more 3D replays; second source for 2026 |
| Race intelligence | Working on real data: forecast, live odds, pit wall, strategies, ghosts, stories, opt-in radio audio | Practice pace, rain and wider wear ranges in the forecast; radio rights before any public use |
| M1: reconcile repository and tools | Complete for this branch checkpoint | Scoped pytest, Ruff, session mypy and uv bootstrap pass; unrelated user files preserved |
| M2: multi-season qualifying data | Complete for 2022–2025 conventional weekends | 71 weekends, 1,418 source rows, provider manifest and overlap audit |
| M3: simple baselines | Complete as a research benchmark | Ridge selected on 2024; 2025 paired interval crosses zero |
| M4: historical-form ablation | Complete as a research ablation | Five models, same eligible rows and common features; form did not win 2024 |
| M5: production ML audit | Partial | FP1/FP2/pre-qualifying phase snapshots, practice-only allowlists and scheduled cutoff audit exist; provider publication times, calibration, driver identity audit and walk-forward 2026 remain |
| P0: domain contracts and repo hardening | Partial | Python event/state contract and reducer tests exist; CI, schema export and ownership remain |
| P1: replay pack | Three-reference offline gate verified; broader contracts partial | Monza/Monaco/Brazil match available final results; 15,162 boundary/arbitrary-time checks and 600 shuffled seeks; context adds 700 as-of checks; 148 source-timed stint histories are reconstructed without changing pack events; full geometry remains |
| P2: 2D Race Control | Partial, real browser interaction proof | Session picker, 0.25×–16× clock, synchronized map/timing/control/weather/status/stints/telemetry cursor, playback transforms and exact source-time jumps; 11 Chromium scenarios pass; versioned driving-line geometry, 12-second selected trail/direction and bounded browser measurements exist; physical geometry and broader rendering evidence remain |
| P3–P4: telemetry and Prediction Lab | Partial, historical phase-aware UI integrated | Three-race six-channel telemetry follows canonical `RaceState`, offline catalog and stronger artifact contracts pass; local qualifying lab serves checksum-verified FP1/FP2/pre-Q snapshots, same-provider 2023 training/2024 validation/2025 holdout and phase feature registries; wider telemetry, publication timestamps and calibration remain |
| P5: strategy simulator and lab | Complete (commit 5c87a8a) | 24 tests pass; deterministic simulator, optimizer, MC, calibration, React 3-tab UI, 4 API endpoints; estimation='simulated' everywhere |
| P6: what-if counterfactual branching | Complete (commit f76d8b6) | 13 tests pass; fork-lap historical/simulated timeline pairs; delta; React WhatIfLab with SVG charts |
| P7: simulated-live WebSocket fan-out | Complete (commit f3098cb) | 7 async tests pass; LiveSession/LiveRegistry, subscriber queue, reconnect delivery, SIMULATED LIVE badge, React hook with backoff; 167 total Python tests |
| P8: Three.js/R3F 3D circuit viewer | Complete (commit fbd4b68) | TypeScript build clean; spline track ribbon, CarDot lerp animation, Top/Orbit cameras, lazy Canvas mount; same CircuitGeometry as 2D |
| M6: walk-forward ML with probabilities | Complete as a research benchmark (2026-10-29) | Pooled 2024–2025 MAE −0.274 [−0.544, −0.042] vs latest practice; Brier beats uniform; intervals conservative; pole-hit not improved. See `ML_WALKFORWARD.md`, plan in `ENHANCEMENT_PLAN.md` |

## Current dependency order

1. Continue P2 with fuller circuit geometry and rendering performance coverage
   while preserving the integrated source-time weather, stint history and
   conservative track-signal state.
2. Expand shared-clock telemetry beyond explicit reference pairs to audited
   driver/lap selection, compatible layouts and sector/corner comparisons;
   continue cross-provider overlap checks for qualifying.
3. Find or retain timestamped practice-result availability before making any
   operational prediction claim. The new phase study uses scheduled practice
   ends and explicitly does not establish provider publication time; details
   and metrics are in `QUALIFYING_PHASES.md`.

The React app now has a three-race offline workstation. The full product
inventory remains required; this is an early integrated slice.


## Current P2 geometry and observation checkpoint (verified and published)

The worktree now contains a versioned, quality-checked driving-line geometry
contract, a selected-driver 12-second trail and estimated movement direction
returned with canonical replay state, and an opt-in browser observation harness.
Three packs were rebuilt from cached OpenF1 source. Offline CLI rebuild, replay/context validators, 360 real trail probes and
11 browser scenarios now pass. Final full Python/static/build checks also pass.
P1/P2 remain partial: physical circuit dimensions, pit-lane geometry, official
timing-line location and broader rendering evidence are still required.

Next: expand telemetry coverage and evaluate a licensed source of physical circuit geometry.
See `REPLAY_GEOMETRY_AND_PERFORMANCE.md` for this checkpoint's evidence.


## P3 multi-session, multi-channel telemetry milestone (verified and published)

Expand the existing distance-aligned comparison to an explicit three-race
catalog, offline reproducible build, and six source-labelled channels with a
persistent cumulative delta. Preserve the canonical replay cursor and hide it
outside the shared sampled interval. Contract validation now checks comparison
mathematics and complete grid coverage; all three real artifacts and integrated
checks pass. This advances P3 without completing arbitrary lap/driver,
cross-year or track-layout comparisons, sector/corner bands or ghost laps.


### 2026-10-16 — telemetry UI review correction

Published P3 source: `5bce32930dfaa802c6ec1c7a54e1a0f7ffce0cf9`. A subsequent
UI/source review found a discrete trace ended at the previous known point
instead of extending its held value to the first missing observation. The path
now draws that final horizontal step to the missing grid point, then breaks;
it does not bridge the unknown interval. A gear regression checks this behavior.
The review also found delta-axis tick text could crowd the zero label. Nearby
text within 14 SVG pixels is suppressed while its grid line remains visible.
These are display corrections; source comparison artifacts and hashes are
unchanged.

Current corrective checks: `cd apps/web && npm run test:unit` — 13 passed;
`npm run build` and `npm run lint` passed. Latest JS is 452.63 KB (148.05 KB
gzip), CSS unchanged at 79.61 KB (15.71 KB gzip). Full
`cd apps/web && npm run test:e2e` passed 14/14 in 36.5 s with both UI fixes.
After cleanup, `npx playwright test --grep='six telemetry channels'` passed
3/3 in 14.4 s. The full suite covers the fixes before cleanup; the targeted
three-race run verifies the subsequent cleanup. Corrective source commit/push
remains pending. Prior 14-scenario/39.2-second evidence applies to the original
published P3 source.

### P3 publication proof

Implementation commit `5bce32930dfaa802c6ec1c7a54e1a0f7ffce0cf9` expanded the catalog and channel UI. Review
correction commit `9a13f6eef679c417fc3bc6a8beddd320504dbc06` fixed held-value traces at missing discrete samples
and crowded mobile delta labels. Both are on `origin/feat/foundation`;
`git ls-remote origin refs/heads/feat/foundation` returned `9a13f6eef679c417fc3bc6a8beddd320504dbc06`. Git
used Aymen Jedidi's repository identity, with no assistant coauthor. The two
unrelated user helpers under `ml/features/` remain untracked and untouched.


## P3 lap library and driver/lap selection (partial P3 advance)

A per-session offline lap library now indexes each driver's available cached
laps. Content-addressed gzip files hold validated `LapTelemetry` instances;
a manifest published only after all referenced files exist records source hashes,
pit-check status and rejected-lap reasons. The UI exposes a `TelemetrySelection`
control above the chart so the user can pick any available driver/lap pair and
apply it without touching the replay clock. The API's `/telemetry/laps` catalog
route returns the manifest; the existing `/telemetry/lap-comparison` route now
accepts `driver_a/lap_a/driver_b/lap_b` query params for library-backed
comparisons. This advances arbitrary lap selection; cross-year, sector and wider
driver coverage remain incomplete.


## P5–P8 milestone summary (2026-10-17)

All four milestones are implemented and pushed to `origin/feat/foundation`.

### P5 Strategy Simulator — commit 5c87a8a
Deterministic lap simulator with tyre/fuel/pit physics; traffic heuristic;
optimizer (0/1/2-stop enumeration + ranking); Monte Carlo with shared worlds;
OLS calibration from real pack data. All output labelled `estimation='simulated'`.
4 FastAPI endpoints. React 3-tab Strategy Lab. 24 tests; 147 total.

### P6 What-If Branching — commit f76d8b6
Fork replay at lap N; historical prefix from measured pack; separate simulated
suffixes per strategy; cumulative time re-rooted at fork. React WhatIfLab with
SVG bar + gap charts and simulation limits disclosure. 13 tests.

### P7 Live WebSocket Fan-Out — commit f3098cb
`LiveSession` asyncio 0.5s tick; SIMULATED LIVE badge mandatory; subscriber
queue fan-out; last snapshot on reconnect; `LiveRegistry` singleton; exponential
backoff React hook. 7 async tests; 167 total Python tests.

### P8 Three.js 3D Circuit Viewer — commit fbd4b68
CatmullRomCurve3 spline from centerline_xy; TubeGeometry track ribbon;
projectOnSpline nearest-point; CarDot sphere + lerp animation; Top/Orbit
cameras; lazy Canvas mount. Same CircuitGeometry source as 2D map.

### What remains
- Walk-forward 2026 evaluation, calibration, provider publication timestamps (M5)
- Broader physical geometry and rendering performance (P2 gate)
- Camera follow-mode for 3D; E2E browser tests for P5–P8
- Real-time OpenF1 live adapter credentials (P7 gate)
- CI, schema export, storage hardening (P0 gate)

**Update 2026-10-29:** M6 evidence extended to 2026 — ensemble does not beat latest practice
under the new regulations (+0.052 [−0.030, +0.136], 12 events); pooled 48-event gain −0.192
[−0.404, −0.015]. Added: one-command ingestion pipeline with quality gate, race-history
chart, 2026 data (12 weekends). See `ENHANCEMENT_PLAN.md`.

**ML/DL/CV mandate status (2026-10-29):** shared infrastructure done; Race Pace Intelligence partial
(trained, evaluated, API; no UI/Strategy Lab hook/multi-lap). Other five modules not started.

## Advanced mandate checkpoint — 2026-10-31 (current; supersedes stale status rows)

Base SHA `129e4b106a7ad06afec124be44095c6f091e66e2`. Implemented/evaluated:
Docker/Compose API+web; optional MLflow, Prometheus and HTTP inference replica;
local training/artifact-import provenance; saved-model reliability API/UI;
read-only LLM incident replay; bounded agent SQL; actual local Ollama evaluation.
MLflow import and real-data refit both succeeded. Existing replay/strategy/ML
were extended, not rebuilt. Details: `MLOPS_AND_DEPLOYMENT.md`.

**Partial:** MLOps (no immutable promotion workflow, remote auth or background
worker orchestration); research/reliability observatories (saved experiments,
not live monitoring); agent (25% on eight synthetic cases; multi-fault/unseen
scenarios still absent). **Not done:** multi-horizon pace, fresh qualifying
holdout, expanded/inductive Driver DNA, Corner Intelligence, detector/tracker
training, interactive overtake cutoff inference. **Blocked:** RaceVision
source/resource gate: RACECAR lacks annotations, A2RL is gated and 67 GB,
NVIDIA driver unavailable. Camera audit: `research/RACEVISION.md`.

Next dependencies: (1) correct Driver DNA inductive normalization and expand
held-out sessions; (2) predeclare multi-horizon pace protocol and stronger
baselines; (3) extend agent fault scenarios/evidence scoring; (4) annotated
camera subset plus storage/GPU gate. Jenkins/Kubernetes remain optional.
Publication state and exact final checks: `CHATGPT_HANDOFF.md`.

### 2026-10-31 follow-on — Driver DNA normalization audit
Implemented/evaluated/API/UI: explicit transductive labels, train-only tensor
normalization contract, same-split classical comparison and checksum-verified
optional study. Logistic Task A 38.43% → 19.79%; LightGBM 30.21% → 12.33%;
Task B remains ~89%/~84%. This **does not** complete Driver DNA: still three
races, no inductive neural model or future-segment evaluation. Next step is
expanded held-out sessions and causal calibration, not relabeling old neural scores.

## Issue #2 — isolated agent comparison (2026-10-31)

Driver DNA normalization audit is published as `5cdac66677e6abb513f84e3ede5f74dd74d00bb6`;
[CI 41226338083](https://github.com/JedidiAymen/F1LAB/actions/runs/41226338083) passed all three jobs.
New branch `feat/issue-2-agent-paired-evaluation` targets `feat/foundation`.
Draft PR #1 was reviewed at `5a95ba26395cf8f7395a8396297409db17ebe02e`,
including its passing CI and 43 local focused checks; it remains unmerged.
A frozen same-model paired local LLM comparison and read-only side-by-side
incident interface are documented in [the paired study](research/AGENT_PAIRED_EVALUATION.md).
Incomplete metadata findings on PR #1 remain explicit review findings.
This does not finish multi-fault/real-incident validation or the DL/CV scope.

Publication verified: implementation `a84259489aae8364a25bcabddb4e5a4e4a712e35`
pushed normally to `feat/issue-2-agent-paired-evaluation`; `git ls-remote`
matched exactly. Draft [PR #3](https://github.com/JedidiAymen/F1LAB/pull/3)
targets `feat/foundation`, unmerged. [PR CI 41229788889](https://github.com/JedidiAymen/F1LAB/actions/runs/41229788889)
passed Python, web and clean-data Compose. Exact Python CI result: **247 passed,
30 skipped in 9.28 s**, default dependency set; mypy 100 files. This differs from
local all-extras verification (307 full-run passes before the final added binding
regression, then 5 focused service passes; 308-test local inventory). Web CI has
16 unit passes, build/lint pass. Compose CI actually builds and checks the bundled
32-case API without raw F1 data. Browser evidence remains local, not a CI job.
PR #1 stays at `5a95ba26395cf8f7395a8396297409db17ebe02e`; foundation stays at
`5cdac66677e6abb513f84e3ede5f74dd74d00bb6`. No PR/main merge or attribution change.
After testing, removed disposable build cache (Docker reported 2.956 GB; shared
runtime layers remain), restoring about 3.2 GiB free; no images/volumes/data deleted.


## 2026-11-29 — Race engineering workstation

Shared Race Control, Strategy and Research navigation, viewport-fitted circuit, persistent transport, and linked race trace and distance comparisons. The Monza replay fork compares a dry, single-driver simulation with five recorded laps at most. Replay elsewhere and the standalone simulation workspaces continue to support their packaged coverage. Extending the fork to Monaco and Brazil, and testing strategy recommendations on held-out races, are separate milestones. [Demo and screenshots](RACE_ENGINEERING_WORKSTATION.md).


## Fan race experience

The fan library, Monza story, event-based replay, battle chart, tyre strategy and optional 3D are integrated. Other available races use provider-backed moments. Expanding editorial coverage remains independent of adding replay packs. [Implementation and reproduction](FAN_RACE_EXPERIENCE.md)

## APEX experience

The focused branch adds an archive, shared-clock fan and engineer replay, Radio Center and responsive analytical workspaces. The next radio dependency is verified permission and availability for audio retrieval and playback. Transcript research also requires a permitted dataset and a human-reviewed evaluation. [Implementation](APEX_EXPERIENCE.md) · [Review](APEX_REVIEW.md)

## APEX Phase II checkpoint

- [x] Separate tyre-verified ranking from unrestricted timing in Strategy Lab.
- [x] Link the homepage through a season-filtered archive to actual weekends and workspaces.
- [x] Carry accepted replay time through close battles, bookmarks, circuit positioning and radio.
- [x] Expand eligible lap coverage and align stacked driving-input traces with the telemetry cursor.
- [x] Audit the local historical cache, generate a bounded request plan, and validate replay, radio metadata and telemetry artifacts.
- [ ] Broaden replays to additional weekends and session types with a resumable acquisition and transform job.
- [ ] Secure permission and an evaluation corpus for historical radio, then measure ranking quality and playback coverage.
- [ ] Complete the remaining product, data and research slices in [feature completeness](FEATURE_COMPLETENESS_MATRIX.md).

## Project Overdrive creative checkpoint

A separate milestone from Phase II work, based on `cf29edd`. It covers homepage, drivers and teams, Race Theater and the circuit scene. The [visual review](OVERDRIVE_VISUAL_REVIEW.md) records the delivered coverage and remaining verification gaps.

## True-scale motion, simulator and F1 theme, 2026-12-31

- [x] Fused motion and true-scale 2D/3D for three races.
- [x] Full-grid seeded race simulator with API, page and playable race.
- [x] Red, carbon and white theme with one masthead on the fan pages.
- [ ] Calibrate win probabilities on many held-out races.
- [ ] Model red flags and the two-compound rule in the full-grid simulator.
