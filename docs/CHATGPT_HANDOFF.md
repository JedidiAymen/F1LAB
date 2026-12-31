# F1LAB handoff

## Season hub, race reports, games and motion — 2026-12-31

Branch `feat/true-scale-motion`, from `312883e`.

**Done:** animated season standings with alternative points systems, race reports with a playing lap chart, tyres and driver ratings for 93 races, a podium game against the forecast, a reaction game, a who-was-quicker map for ghost laps, one navigation with search, a phone bar, and a home page built on results.

**Proven:** rebuilt totals match the known official points of the leading drivers in 2023, 2024 and 2025.

**Partial:** the driver rating is F1LAB's own formula and is not validated. 2026 totals have no second source. 3D replays exist for three races.

**Notable failure fixed:** the provider has no points for some finishers in two 2023 races. They are filled from the rules and labelled.

**Run:** `.venv/bin/python -m f1_racelab.ml.forecast.fetch`, then `.venv/bin/python -m f1_racelab.session.season`, then start the API and Vite and open `/season`. Details: [season and motion](SEASON_AND_MOTION.md).

## Race intelligence and real radio — 2026-12-31

Branch `feat/true-scale-motion`, from `ac5ffd0`.

**Done:** pre-race forecast, learned passing and tyre wear, live win odds, Beat the pit wall, strategy finder, ghost car, automatic race stories, red flags, virtual safety cars and penalties in the simulator, and opt-in playback of the real published radio clips.

**Proven:** top-10 forecast beats grid order (0.138 against 0.148 Brier, 66 races). Half-distance win odds beat position alone (0.019 against 0.030). Passing model beats a constant rate (0.074 against 0.099).

**Partial:** win and podium forecasts are not proven better than grid order. Tyre wear ranges cover 71%, not 80%. Radio rights are not established, so the flag is off by default.

**Not done:** practice pace and rain in the forecast, tyre age and DRS in the pass model, damage and team orders, live timing.

**Notable failures fixed:** a frozen speed feed misplaced Albon at Monza, pit stops in progress inflated live odds, and an unlabelled tyre dropped a race.

**Run:** build steps, method and all figures are in [Race intelligence](RACE_INTELLIGENCE.md). Pages: `/forecast`, `/pitwall/monza-2025`, `/ghost/monza-2025`, `/simulator/monza-2025`. Radio: start the API with `F1LAB_PROVIDER_RADIO=1` ([details](TEAM_RADIO_ARCHITECTURE.md)).

## True-scale motion, race simulator and F1 theme — 2026-12-31

Branch `feat/true-scale-motion`, from `d21d366`.

**Done:** cars move at true scale on every frame in 2D and 3D, from fused OpenF1 speed and position. The 3D circuit has real elevation, eight cameras and a speed readout. A full-grid simulator at `/simulator` changes a driver's grid slot, pace, tyre plan and safety car, then shows odds, a lap chart and a playable race. The app uses a red, carbon and white theme.

**Partial:** simulator odds are fitted to the same race and are not calibrated. Scenery is illustrative. Cars are original models without team marks.

**Not done at that checkpoint:** red flags, penalties and damage in the simulator; live timing; calibration on held-out races.

**Run:** `.venv/bin/python -m f1_racelab.session.motion --session all`, start the API and Vite, then open `/simulator/monza-2025`.

Method, metrics, failures and limits: [Motion pipeline and race simulator](MOTION_PIPELINE.md). Checks: [Test evidence](TEST_EVIDENCE.md).

## APEX checkpoint, 2026-11-30

## APEX experience and Team Radio

Branch `feat/apex-experience` descends from `feat/race-engineering-workstation` at `8aec1a2` via the fan replay checkpoint `b3db112`. The radio index checkpoint is `85d3dea`, with playback components at `35e953d`. APEX adds the red-and-asphalt archive, explicit resume and favorites, a single fan/engineer player, a zoomable circuit, the optional framed 3D camera, a radio workspace with clustered timeline, and refreshed analytics and strategy workspaces. [Implementation and local startup](APEX_EXPERIENCE.md) · [Before and after, check results and benchmark](APEX_REVIEW.md) · [Delegation and review](APEX_AGENT_EXECUTION.md)

`apps/web/src/App.tsx` routes the archive and workspaces. `components/ReplayWorkspace.tsx` owns the only replay clock, publishes signed session seconds, and keeps driver focus and time across workspace changes. `components/radio` holds shared mode filters, the one-element player, queue policies and browser UI. `src/f1_racelab/session/team_radio.py` normalizes provider time, validates session identity, creates stable IDs and derives contextual estimates. `Apex.css`, `ApexAnalysis.css` and `lib/apex-motion.ts` define the presentation.

The local radio audit found 32 Monza, 195 Monaco and 61 São Paulo published records. Availability is metadata-only, so original recordings and transcripts are unavailable. Authorized fixtures exercise playback and cancellation. The metadata heuristic tags 12 records at its default threshold and remains unevaluated against human judgment. [Architecture](TEAM_RADIO_ARCHITECTURE.md) · [Coverage and permissions](TEAM_RADIO_DATA_COVERAGE.md) · [Research limits](RADIO_INTELLIGENCE.md)

To demo, build or locate all three packs, build the radio indexes with `.venv/bin/python -m f1_racelab.session.team_radio`, start the API and Vite, and open the archive. Use **Explore Monza 2025** and **Play from start**, then switch between circuit and Radio Center. Choose an Important row and seek to its published timestamp. Select a driver in Race Control, enter 3D and try Orbit or Top, or open Compare laps. Scientific result values and deterministic simulation remain inherited. Known gaps include licensed historical audio and permitted transcripts, provider-sourced corner/sector geometry, physical phone runs and broad long-duration performance measurements.

## Earlier checkpoints

## Fan-first race stories

The default entry is a race library, with an authored Monza story and a shared-clock player at `/race/:slug/watch`. The fan player has a signed two-driver gap chart, tyre strategy, optional 3D, persistent spoiler preference and simplified telemetry. Monaco and São Paulo use local source-backed moments. Analysis remains at `/race-control`. The Monza lap-46 moment starts paused at 4055.629 s and its pit marker seeks to 4070.629 s. See [the fan race guide](FAN_RACE_EXPERIENCE.md) for map and model limitations, screenshots, recordings and reproduction. [Test evidence](TEST_EVIDENCE.md) records verification.

## Race engineering workstation

Branch `feat/race-engineering-workstation` starts from `0b9c14b46cd6de7a03c1d983e1def95edf3d9c6e`. The shared Race Control, Strategy and Research shell is implemented. Race Control shows a viewport-fitted source map, compact timing, driver inspector and permanent replay transport. Track, Race trace and Compare laps share the existing clock. The selected driver and paused time persist on workspace changes. Compare laps now offers linked estimated distance segments.

In the 2025 Monza race, select VER and seek near 00:51:04. **Fork strategy here** captures the session time and resolves lap 34 at 3044.230 s from the OpenF1 pack. Simulate hard tyres on lap 36. Recorded stop is lap 37. The cumulative modeled minus recorded difference through lap 39 is −5.091 s. The deterministic green-flag coefficients include the same race. Missing recorded timing produces a gap and leaves subsequent cumulative comparisons unknown. The standalone What-If view labels fallback prefix timing as estimated.

Architecture: `ReplaySource → SessionEvent → RaceState` remains the only replay clock/state pipeline. `strategy/replay_fork.py` resolves the fork and emits a bounded comparison through typed GET/POST routes in `api.py`. `App.tsx` hosts the workstation and `ReplayStrategyFork.tsx` renders the result in the desktop inspector or mobile sheet. Reproduction, source terms, visual references and five screenshots are in [Race engineering workstation](RACE_ENGINEERING_WORKSTATION.md). Exact test commands and caveats are in [Test evidence](TEST_EVIDENCE.md), with the source map in [Implementation atlas](IMPLEMENTATION_ATLAS.md).

Monza is the only replay-led pit fork. Monaco and Brazil remain usable in Race Control. Multi-car strategy, held-out calibration, strategy recommendations, and further research milestones below remain open. The October notes below record the inherited paired-agent and research checkpoints.

## Current Issue #2 review checkpoint — paired agent evaluation

Branch `feat/issue-2-agent-paired-evaluation`, based on fetched/remote-verified
foundation `5cdac66677e6abb513f84e3ede5f74dd74d00bb6` (CI 41226338083 green).
Reviewed draft PR #1 `5a95ba26395cf8f7395a8396297409db17ebe02e`, passing CI
41225692954 and 43 focused checks; kept it unchanged and unmerged. Found absent
versions counted as disagreements and missing configuration keys hidden by the
preflight tool; these are incomplete-evidence review findings, not repaired inputs.

**Implemented and evaluated:** same-Qwen3/same-data paired process-isolated
comparison, fixed seeds/options and source/model/input hashes; resumable atomic
case evidence, writer lock and family-cluster bootstrap. Actual 32 model
investigations on synthetic data: both arms **6/16 (37.5%)**, delta **0 pp,
95% [−37.5,+37.5] pp**. PR #1 trades missing-data success for version success;
three step-budget exhaustions and two invalid-table SQL calls retained. Prior
2/8 LLM and 200/200 scripted results remain distinct. No improvement established.

**Evidence review:** both arms 5/16 supported explanations under inspectable
engineering adjudication, despite zero nonexistent citation IDs. All 32 verdicts
have specific reasons/cited IDs. This is not independent blinded human labeling.
Mean latencies 16.2647/16.6963 s are descriptive on a shared desktop; a 63.84 s
memory-pressure control is retained. No model fine-tuning or real-incident claim.

**Integrated demo:** existing Research & reliability workspace → “Same incident.
Two investigations.” Select a paired fault, compare results, expand cited tools,
read support reasons and input/model/source hashes. New GET-only
`/api/v1/research/agent-paired` verifies bundle checksums/protocol/annotations and
recomputes scores; returns 503 on corrupt/missing artifacts. Compose bundles
272 KiB actual output on generated fixtures; no Ollama/raw F1 data needed for
replay. Existing original eight-case replay remains available.

**Files/reproduction:** [paired research study](research/AGENT_PAIRED_EVALUATION.md)
contains model/dataset card, licensing, exact frozen worktree/runner commands,
all metrics/negatives and artifact hashes. [Atlas](IMPLEMENTATION_ATLAS.md)
maps runner/service/API/UI/tests. [Test evidence](TEST_EVIDENCE.md) records checks:
307 Python, Ruff/mypy 100 files, 16 web units, 25 full dev browsers; screenshot
refinements have a further focused browser pass. Implementation `a84259489aae8364a25bcabddb4e5a4e4a712e35`, draft PR #3,
remote CI 41229788889 green; exact default-CI counts are in the publication entry.

**Still not done:** multi-fault/ambiguous/incomplete/unknown-mechanism evaluation,
real-manifest investigation, wider Driver DNA and inductive neural training,
future-segment/corner study, annotated-RGB detector training, historical-cutoff
overtake UI and remaining Issue #2 gates. GPU driver unavailable; storage and
shared-host memory constrain large downloads/training. CPU and bounded-data work
remain feasible; these constraints do not mark the full mandate complete.
Next: publish this separate tested PR, then advance expanded inductive Driver DNA
on another branch targeting foundation; keep all review PRs unmerged.

## Previously published foundation milestones

**Read this current digest first.** The long sections below the historical divider
are retained implementation history; their old completion/status lists are not
current. Base/fetched SHA: `129e4b106a7ad06afec124be44095c6f091e66e2`, branch
`feat/foundation`. MLOps implementation `7238387d206125413d1403b739909cc3e787bade`
is pushed and remote-verified. [GitHub Actions run 41211311973](https://github.com/JedidiAymen/F1LAB/actions/runs/41211311973)
completed successfully for Python, web and Compose. Follow-on normalization
publication is recorded below after verification.
Owner Git identity retained; two unrelated untracked `ml/features/` scripts untouched.

## Latest follow-on — Driver DNA normalization audit

Real CPU same-cohort study on 1,749 laps, 1,046 shared-driver Task A test laps,
19 teammate pairs: logistic cross-circuit accuracy **38.43% transductive → 19.79%
training-only**; LightGBM **30.21% → 12.33%**. Teammate accuracy remains 88.80%
logistic and 83.92% LightGBM. This exposes an availability assumption; no fresh
holdout, larger dataset, intrinsic driving-style proof or new neural model.
Original neural results remain explicitly transductive and cannot be compared
directly to the new inductive-normalization baseline scores.

Added train-only tensor fit/apply contracts with held-out poisoning tests,
`ml/driver_dna/normalization_study.py`, hash-verified optional existing API study
and a Driver DNA UI comparison table. Existing artifacts preserved. Reproduce:
`OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=2 .venv/bin/python -m f1_racelab.ml.driver_dna.normalization_study`.
Full Python **297/297 (28.25 s)**; Ruff/mypy **99 files**; web lint/build and
16 unit tests pass; full dev Chromium **23/23 (51.5 s)**. Detailed input/output
hashes, per-circuit/pair results, code map and caveats: [Driver DNA study](research/DRIVER_DNA.md).
Docker dependency caching now excludes README changes. Final local Compose
Chromium **23/23 (32.0 s)**, all three real replay packs, model health/inference
and Nginx simulated-live WebSocket smoke checks pass. Published as `5cdac66677e6abb513f84e3ede5f74dd74d00bb6`, remote verified;
GitHub Actions run 41226338083 passed Python, web and Compose.

## Done and proven in this checkpoint

- Production Dockerfiles for the existing FastAPI and React app; local Compose
  default API+web, independent MLflow/Prometheus/HTTP-inference profiles, prior
  storage services behind a profile. Non-root/read-only app runtimes, read-only
  local artifacts, digest-pinned bases, localhost ports, health/resource/log
  controls, graceful ingest shutdown, Nginx API and WebSocket forwarding.
- Read-only startup bug fixed: FastF1 cache initialization moved from import
  into ingestion. `/healthz`, explicit presence-only readiness, stronger model
  health, bounded route-template Prometheus metrics and correlation/failure logs.
- Model registry save now records local training provenance and optionally
  syncs experiment/metrics/model/card/checksum/run artifacts to MLflow REST.
  **Actual** artifact import and cached-real-data model refit both synchronized.
  Old model/card preserved; refit produced identical weights SHA. Imported
  artifacts are labeled imports; refit scores remain inherited walk-forward
  evidence, not newly measured holdout performance.
- Reliability report recomputes paired baseline comparisons, seasonal bias,
  descriptive input drift and source hashes from saved real experiments; API
  verifies report SHA. Research & reliability UI adds season/failure selection,
  feature availability/model provenance and a read-only saved LLM investigation.
- Actual local Qwen3 8B evaluation: **2/8 correct (25%)**, mean latency
  **17.4275 s**, 24 tool calls, zero nonexistent citation IDs, six incorrect
  no-material-discrepancy conclusions. Citation existence does not establish
  support. Committed small sample is real LLM output on **synthetic fault data**;
  clean checkout/image can replay it without real F1 artifacts or model download.
- SQL boundary: parser-checked single SELECT, bounded query/rows/columns/string
  results, deadline+recovery, thread/memory/spill limits, external access and
  extension loading disabled, configuration locked. Cooperative limits are not
  a public multitenant hostile-code sandbox.
- Existing Three.js viewer code now loads on request, preserving canonical
  geometry/state. Initial JS chunk 1,443.87 → 516.23 KB; this is a build-size
  result, not measured loading/FPS. Existing overtake SVG duplicate-key warning
  fixed. Dev-only lazy Recharts reload fixed through prebundling.
- RaceVision primary-source audit: RACECAR is NC-licensed but lacks annotations;
  A2RL is gated, LiDAR-focused and published as a 67 GB repository; local NVIDIA
  driver unavailable. No video/large camera dataset downloaded; no detector trained.

## Metrics and evidence limits

Real saved pace evaluation: 85 dataset races / 83,523 frame rows; 65 scored races /
57,679 green-clean laps. LightGBM MAE 0.5749016 s vs persistence 0.5929278 s;
paired delta −0.0180262 s, 95% race-clustered interval [−0.0572999,+0.0294185].
**No reliable gain.** PSI compares 67,120 prepared 2023–25 rows with 16,403 in
2026: anchor pace 0.28498, track temperature 1.35004, air temperature 1.59088.
Calendar/circuit/weather mix can explain shifts; no causal or fresh-test claim.

Existing research retained: qualifying negative transfer in 2026; Driver DNA
1,749 laps/three races with TCN not clearly better than handcrafted logistic;
overtake LightGBM Brier 0.0329 vs gap-only 0.0407 and negative isotonic result;
neural qualifying no reliable improvement. The earlier saved 24-case local LLM
run (33.3%) exists but uses a different protocol. Reference 200/200 is scripted
solvability, not LLM performance. Full research scope is **not complete**.

## Verification and demo

Baseline: 271 Python tests; 20 Chromium; Python/web static gates pass.
Final: **289 Python passed (28.75 s)**, Ruff clean, mypy **98 source files**;
frontend lint/type/build, **16 Node tests**; full dev Chromium **22/22 (50.6 s)**;
full **production Compose Chromium 22/22 (29.2 s)**. Desktop/mobile screenshots
were rendered and visually reviewed. Model health and real-model POST pass;
sample forecast 98.058597 s with raw q10/q90 97.660048/98.220698 s (execution
example only, not quality evidence). All three real packs load and Nginx forwards
a `SIMULATED LIVE` WebSocket snapshot. Prometheus target `up`; independent
inference/MLflow healthy. Isolated read-only image with no network/mounts verifies
missing-data behavior and bundled eight-case incident replay. New GitHub Actions
Compose job exists; remote workflow status must be checked after publication.

```bash
docker compose up --build --wait api web
# http://127.0.0.1:8080 → Research & reliability
docker compose --profile mlops up -d --wait mlflow
docker compose --profile observability up -d prometheus
docker compose --profile inference up -d --wait inference
.venv/bin/python scripts/smoke_compose.py --require-data --require-model
.venv/bin/python -m f1_racelab.ml.common.reliability
uv sync --frozen --dev --all-extras
.venv/bin/pytest -q -W ignore
.venv/bin/ruff check src tests scripts
.venv/bin/mypy src/f1_racelab
cd apps/web
npm run lint && npm run test:unit && npm run build && npm run test:e2e
F1LAB_E2E_BASE_URL=http://127.0.0.1:8080 npm run test:e2e
```

Real workspaces need existing ignored `data/processed` artifacts; clean checkout
still serves app, missing-data statuses and the bundled synthetic-fault LLM replay.
Demo narrative: open research, read the paired no-gain verdict, select season
2026 and a failure race, expand feature/source lineage, then select the saved
`config_drift-s1` incident and expand `t3: config_diff`. This reveals actual
examined configuration and source hashes. No on-demand LLM/SQL executes in UI.

## Architecture, file map and operational caveats

Preserved `RaceSource → SessionEvent → RaceState`; no second race clock.
New files: `infra/{api.Dockerfile,web.Dockerfile,nginx.conf,prometheus.yml}`,
`operations.py`, `ml/common/{tracking,reliability}.py`,
`agents/forecast_debug/service.py`, `scripts/smoke_compose.py`,
web `ResearchObservatory`, `AgentInvestigation`, `Circuit3DLoader`, and focused
tests. API routes and algorithms: [deployment/MLOps](MLOPS_AND_DEPLOYMENT.md),
[atlas](IMPLEMENTATION_ATLAS.md), [agent study](research/FORECAST_DEBUG_AGENT.md).
Primary-source camera audit: [RaceVision](research/RACEVISION.md).
Source/result hashes, MLflow run IDs, exact commands and all failures are in
those notes plus [test evidence](TEST_EVIDENCE.md) and [experiment register](EXPERIMENT_REGISTER.md).

Hardware at audit: 20 logical CPUs, 15 GiB RAM, only 6.5 GiB free disk; NVIDIA
driver unavailable. Cold image build consumes several GiB transiently. Only
session-created disposable build cache/superseded images were reclaimed; no
prior user images/volumes/data were deleted. Initial read-only startup and
disk-full browser failures were fixed/retested. A production timing difference
exposed a broad pre-existing `role=status` test selector; it now specifically
checks pit-resource coverage. Existing npm advisories/large deferred chunks and
Three.js deprecations remain. Do not claim security audit, production hosting,
remote storage, GPU training or measured browser performance.

## Partial / not done / next work

MLOps remains partial: immutable run directories, promotion/rollback, background
workers/spans, remote auth, production alerts and live drift absent. Observatory
is saved research, not a live production monitor. No new multi-horizon pace,
fresh untouched qualifying evaluation, expanded dataset or inductive neural Driver DNA,
Corner Intelligence, overtake historical-cutoff service, multi-fault/unseen
agent cases or trained RaceVision/tracker. Radio rights/live subscription remain
unavailable. Existing strategy is assumption-driven, not a proven race-winning
decision system. No public deployment, main merge or history rewrite.

Next: expand Driver DNA held-out data and train/evaluate inductive neural models; predeclare
multi-horizon pace study with fair baselines; extend agent multi-fault/evidence
scoring; obtain a small annotated permitted camera subset plus storage/GPU gate.
Detailed decision rationale: [decisions](DECISIONS.md), [learning glossary](GLOSSARY_FOR_LEARNING.md),
[worklog](AGENT_WORKLOG.md), [roadmap](ROADMAP.md).

Owner steering after this checkpoint: first review draft PR #1 and its passing
CI, then follow [GitHub Issue #2](https://github.com/JedidiAymen/F1LAB/issues/2)
for the remaining ML/DL/CV milestones. Use small reviewable branches and draft
pull requests for new work; never automatically merge review PRs or merge main.
Preserve negative results, licenses, authorized owner identity and exact blockers.

---

# Historical handoff notes (superseded by the current digest above)

**Status at 2026-10-17 UTC:** qualifying research benchmark complete; a
historical Prediction Lab is now integrated; three real historical race packs
build, reconcile and play through one local API/UI:
Monza 2025, Monaco 2023 and Brazil 2024. Stored packs/events are schema 2;
current `RaceState` output is schema 3 with source-time weather, conservative
global track signals and as-of tyre stint history. Fifteen actual Chromium
browser scenarios pass (including one that selects a new driver/lap pair from
the UI), and desktop/mobile screenshots were inspected. P1/P2
remain partial. Versioned approximate driving-line geometry, a selected-driver
12-second trail/direction and fingerprinted local browser observations now
exist; physical circuit geometry remains incomplete. Three-race six-channel
telemetry comparisons (Monza/Monaco/Brazil) now expose speed, throttle, brake
source value, RPM, gear and DRS plus persistent time delta through the local
API/UI. A full per-session, per-driver, per-lap lap library is built offline
from cached source; arbitrary driver/lap pairs can be selected and applied
through the UI without changing the replay clock. P3/P4 remain partial; a
three-phase historical qualifying lab is integrated, while exact feature
publication timestamps, calibration and cross-year sector comparisons remain
incomplete. **P5 (Strategy Lab) is now implemented**: deterministic lap
simulator, optimizer, Monte Carlo (shared-world), calibration module, 4
FastAPI endpoints, React 3-tab Strategy Lab panel (Best Strategies / Custom
Compare / Monte Carlo with compound badges, pit stop editor, results tables,
simulation limits disclosure). 147 Python tests pass. The overall product goal
is far from complete.
Telemetry source starts at `89351502ccb6389c25886d18022430f2ce6319f8`, with comparison
foundation commit `2ac01012c780552f26bd9504f88c9cac87541000` and docs checkpoint
`10b53fd4905a6a22ad94ac249dc9632ce016845e` pushed and remote-verified. The
current UI integration starts from that checkpoint; commit
`43e12407a7f13e02b0eb6d6a3fc0206442ca5816` is pushed to
`origin/feat/foundation` and remote-verified. Git uses the repository's Aymen
Jedidi identity and no assistant coauthor trailers. Two unrelated untracked
`ml/features/` helpers remain untouched.

The latest Prediction Lab implementation is commit
`8a2c06c898e93f0083058a7abb3bcbd5b3f9b606`, pushed and remote-verified on
`origin/feat/foundation`; the owner's identity is the author.

The lap library and selection UI implementation is commit
`32db149737d56d5e32147fdde5080820cf9eb499`, pushed and remote-verified on
`origin/feat/foundation`.

The P5 Strategy Lab implementation is commit `5c87a8a`, pushed and
remote-verified on `origin/feat/foundation`.

## What exists and what does not

- **Done before this run:** Monza 2025 practice/qualifying exploration; Sprint 2
  FastF1 feature builder, chronological backtest code and synthetic tests.
  The saved single-Monza result (MAE 2.70 positions, Spearman 0.823) is a
  one-event comparison, not a generalization score.
- **Implemented in this run:** project-scoped pytest collection, a public
  OpenF1 historical adapter with raw response cache and request pacing,
  common-source qualifying feature set, provider-labelled dataset merge,
  event-paired bootstrap and coverage outputs, and normalization tests.
- **Done in this run:** OpenF1 ingestion for 2023–2025, merged 2022–2025
  dataset, real 2024 model selection and 2025 held-out evaluation, five-model
  form ablation, one-event provider overlap audit, one manual historical-form
  trace, and executed notebook chart. See `EXPERIMENT_REGISTER.md`.
- **Replay reference gate verified:** Python Pydantic events/state, pure
  ordered reducer, `RaceSource`, indexed/checkpointed `ReplaySource` and
  audited session catalog. Schema 2 packs/events remain readable; emitted
  `RaceState` is schema 3. The
  three current packs contain 5,654 events, including 350 weather observations
  and 14 global track signals, plus 799,422 retained source XY points and 148
  normalized source stint events.
  Available final positions and lap totals reconcile; 15,162 event-boundary/
  regular cutoffs and 600 shuffled jumps pass. `REPLAY_GOLDEN_SESSIONS.md` and
  `REPLAY_CONTEXT.md` contain per-race hashes, source audit and limits.
- **Partial Race Control UI:** local catalog and per-session state API;
  session picker, anchored central clock, 0.25×–16×, exact seek/control and
  race-start jumps, timing tower, driver focus, approximate 2D map, full
  prior control feed, missing-source indicators, weather freshness and rainfall
  change navigation, conservative track-status summary, source-time tyre
  history, playback-only map transforms, mobile transport and the Monza
  telemetry comparison. Time-dependent panels share one returned state; the
  telemetry plot reads a separate local artifact while its crosshair follows
  that state's session time. React polls at 5 Hz rather than rerendering the
  whole tree on every animation frame.
- **Source quality:** Monaco `pit` is HTTP 404, so capability is absent and
  UI displays unavailable. Brazil STR's null stint start is counted/skipped;
  HUL's null DSQ lap total is excluded from that QA comparison. Global
  SC/VSC/red-flag messages remain preserved. Context audit matches all 350
  retained weather observations to cached raw records, performs 700
  before/exact-time checks, and verifies 14 reviewed global signal boundaries.
  Rainfall reports are presence only; no wet-surface or intensity estimate is
  shown. Unknown restarts and ending notices do not imply green.
- **Partial:** Three-race six-channel telemetry with a shared-clock cursor.
  Per-session lap library (content-addressed gzip, manifest validated against
  source hashes) supports arbitrary driver/lap selection from the UI without
  contacting any provider. Monza has 2 available drivers (VER/NOR) with 22/23
  cached laps; Monaco and Brazil each have 2 available drivers (VER/SAI or
  VER/OCO) with ~45–61 laps each. Other drivers lack cached car_data; their
  unavailable status is labelled. Distance is speed-integrated and estimated.
- **P5 Strategy Lab — done:** `src/f1_racelab/strategy/` with `models.py`
  (TyreCompoundModel, FuelModel, PitModel, RaceSpec; calibrated dicts for
  monza-2025/monaco-2023/brazil-2024), `simulator.py` (deterministic lap
  simulator; traffic heuristic; estimation='simulated' everywhere),
  `optimizer.py` (enumerate_strategies 0/1/2-stop, compare_strategies, best_strategies),
  `monte_carlo.py` (MCWorld seeded Gaussian, mc_compare shared-world),
  `calibration.py` (OLS tyre degradation after fuel removal, pit model stats,
  sanity_check_monza). Four API endpoints: GET/POST
  `/api/v1/strategy/{slug}/info|compare|best|montecarlo`. React 3-tab Strategy
  Lab panel (StrategyLab.tsx + StrategyLab.css): Best Strategies (compound +
  stop picker → ranked table), Custom Compare (side-by-side strategy editors
  with add/remove pit stops), Monte Carlo (P5/P50/P95 + win fraction). 24 new
  strategy tests; 147 total passing.
- **Not done:** after-FP1/after-FP2 forecasts, per-feature observation-time
  lineage and probability calibration; surveyed/full geometry and measured
  rendering performance; retirement-time handling; cross-year/sector
  telemetry comparisons; wider driver car_data caching; P6 what-if branching;
  P7 live WebSocket; P8 3D viewer; CI and storage/schema-export hardening.
  The full product goal remains active. E2E Playwright test for Strategy Lab
  not yet written (requires backend running with pack).

## Why the provider changed

The initial local `qualifying_2022_2023_2024_2025.parquet` had only 360 rows:
17 conventional 2022 weekends plus 2025 Monza. The prior ingestion log hit
FastF1's 500 calls/hour limit. This run completed two more cached 2022
weekends, but uncached 2023 F1 timing failed; a direct 2023 Bahrain timing URL
returned HTTP 401. OpenF1 documents public historical data from 2023 onward
and returned Q phase times, FP3 results and driver/team identity. We preserve
the original dataset and build a separate source-labelled one. See
`DATA_CONTRACTS.md`, `DECISIONS.md` and [OpenF1 docs](https://openf1.org/docs/).

## Architecture and source map

`src/f1_racelab/data/fastf1_source.py` configures the local cache;
`features/qualifying.py` computes practice rows and post-Q labels;
`data/qualifying_dataset.py` stores FastF1 event Parquets;
`data/openf1_qualifying.py` stores OpenF1 JSON and normalizes 2023–2025;
`data/mixed_qualifying.py` combines providers;
`features/historical_qualifying.py` creates strictly lagged driver/team form;
`models/qualifying_backtest.py` and `models/qualifying_ablation.py` fit and
evaluate five candidate rankings. `IMPLEMENTATION_ATLAS.md` describes inputs,
outputs, formulas, tests and caveats per function. `ARCHITECTURE.md` diagrams
the actual data flow and partial unified replay architecture. The new
`session/contracts.py`, `session/reducer.py`, `session/source.py`,
`session/openf1_replay.py`, `session/replay_source.py` and
`session/validate_replay.py` provide the first canonical, real-data replay
path. `session/catalog.py` defines the three supported specifications.
`session/openf1_context.py` validates provider weather and cautiously maps
global status phrases; `session/validate_context.py` independently checks raw
cache lineage and source-time boundaries. The schema and limits are documented
in `REPLAY_CONTEXT.md`. The new `telemetry/contracts.py`,
`telemetry/distance_alignment.py` and
`telemetry/openf1_lap_comparison.py` define and reproduce the first
distance-aligned lap comparison. `api.py` serves the validated local artifact;
`web/components/TelemetryPanel.tsx` draws its speed/delta graph and derives its
crosshair from the shared replay time. Detailed source hashes, API behavior and
limitations are in `DISTANCE_ALIGNED_TELEMETRY.md`.
Compressed packs/manifests/QA stay ignored under `data/processed/replay_packs/`.
`src/f1_racelab/api.py` caches sources by session slug;
`apps/web/src/App.tsx` and `App.css` render the UI with
`src/lib/playback-clock.ts` as the browser clock.
`tests/test_replay_api.py` tests cross-session isolation synthetically;
`apps/web/e2e/replay.spec.ts` tests real local packs in Chromium.

## Reproduction and evidence

```bash
uv sync --dev
.venv/bin/pytest -q
.venv/bin/python -m f1_racelab.data.openf1_qualifying --years 2023 2024 2025
.venv/bin/python -m f1_racelab.data.mixed_qualifying
.venv/bin/python -m f1_racelab.models.qualifying_backtest --dataset data/processed/qualifying_mixed_2022_2023_2024_2025.parquet --feature-set common
.venv/bin/python -m f1_racelab.models.qualifying_ablation --dataset data/processed/qualifying_mixed_2022_2023_2024_2025.parquet --feature-set common
.venv/bin/python -m f1_racelab.session.openf1_sample
.venv/bin/python -m f1_racelab.session.openf1_replay
.venv/bin/python -m f1_racelab.session.openf1_replay --session monaco-2023
.venv/bin/python -m f1_racelab.session.openf1_replay --session brazil-2024
.venv/bin/python -m f1_racelab.session.validate_replay --all
.venv/bin/python -m f1_racelab.session.validate_context --all
.venv/bin/python -m f1_racelab.telemetry.openf1_lap_comparison
.venv/bin/python -m f1_racelab.session.audit_candidates
.venv/bin/uvicorn f1_racelab.api:app --host 127.0.0.1 --port 8000
cd apps/web && npm ci && npm run dev -- --host 127.0.0.1
```

Start the API and frontend commands in separate terminals. Choose a session,
jump to race start, play/pause/seek and select a driver. In Monaco, select the
rain report at 4,363.946 s, seek to the dry report at 5,923.949 s, then seek
back; weather follows the canonical replay clock. In Brazil, inspect VSC ending
at 3,590 s, red at 4,042 s, session restart at 5,520.39 s (shown
RUNNING / UNKNOWN), and “SAFETY CAR IN THIS LAP” at 6,484 s. Monaco shows
unavailable pit records. Restart the API after rebuilding packs.

From `apps/web`, `npx playwright install chromium`,
`npm run test:unit` and `npm run test:e2e` run the clock and actual browser
checks. The browser suite launches/cleans up its own local servers on
8011/5181, requires all three packs and performs no provider downloads.
It passed **8/8**; screenshots under ignored
`data/processed/browser_tests/results/` were visually inspected at
desktop 1440×1000 and mobile 390×844. No measured 60 Hz/FPS claim is made.

The latest full Python test run passed **51/51** with one existing deprecation
warning; three JS unit tests passed, Ruff passed, mypy passed for 13 session/API
source files, and web ESLint/TypeScript/Vite build passed. The eight-case
Chromium suite passes; the latest source-timed stint and playback screenshots
were inspected. `npm ci` uses a
tracked lockfile.
Exact commands are
in `TEST_EVIDENCE.md`. Fixture tests are separate from the real provider data
and model experiment. Generated
datasets and metrics are under ignored `data/processed/`; inspect
`qualifying_mixed_manifest.json`, ingestion CSV, `qualifying_backtest/` and
`qualifying_ablation/`. The mixed file has 71 conventional weekends and 1,418
source rows, with 35/18/18 eligible train/validation/test events and
684/342/354 evaluated rows. Its SHA-256 is
`eef5a7277d2f62fdf263e94cadbc7a5f5c38cd6acdbea9dc00549d5caef37fd8`.
Ridge won on 2024 MAE (2.8362 vs FP3 2.8975). Its held-out 2025 MAE was
3.2433 vs FP3 3.3141, with paired event delta -0.0708 and 95% bootstrap
interval [-0.2934, +0.1587]. The interval crosses zero, so no reliable
improvement is claimed.

Monza/Monaco/Brazil match 18/18, 19/19 and 15/15 classified positions and
20/20, 20/20 and 19/19 available lap totals; Brazil has one unavailable DSQ
lap-total label. The validator compares all discrete/audit fields through
15,162 event-boundary/regular cutoffs plus 600 seed-42 shuffled revisits.
It preserves a measured first coordinate for 59 source-driver series;
Brazil ALB has no retained location series. Latest per-race p50/p95 seek ms:
Monza 1.301/2.814, Monaco 1.376/3.229, Brazil 1.236/2.734.
Full artifact hashes and limits are in `REPLAY_GOLDEN_SESSIONS.md`;
the combined local report is `replay_packs/golden_sessions.qa.json`.
Packs change hashes on rebuild because ingest/gzip timestamps change.

## Latest milestone — source-time stints and map motion

Implementation commit `4a0434aea67ff99a2f949abc08babdcbf0b50578` is pushed
and remote-verified.

`TyreStintState` carries source event/time, compound, one-based lap range,
quality, start tyre age and closing event. A lap event advances only its open
stint; a later start closes it at the latest completed lap. The reducer does
not copy provider `lap_end` into an earlier start, preventing future leakage.
Monza/Monaco/Brazil retain 39/57/52 normalized stints (148 total); Brazil's
two unusable source start rows remain counted in coverage. Monaco HUL/car 27
has two distinct lap-1 starts, both retained and visibly labelled as an
overlap.

The UI lists stints for the focused driver at the shared canonical state time.
Map SVG transforms use a 180 ms CSS transition only during playback when a
forward state sample is at most four seconds ahead. Paused exact seeks,
including small forward seeks, reverse seeks and reduced motion are immediate.
This is visual interpolation; the API remains 5 Hz and coordinates remain
approximate.

Modified source: `contracts.py`, `reducer.py`, `validate_replay.py`,
`App.tsx`, `App.css`, `session-context.ts`, new `StintPanel.tsx`, their
reducer/API/context tests and `apps/web/e2e/replay.spec.ts`. Implementation
details, exact command output, OpenF1 source/license links, screenshot paths,
initial browser-test failure, limitations and reproduction are in
`REPLAY_STINTS_AND_MOTION.md`.

Latest verification: 51 Python tests; Ruff; 13-file session/API mypy; 3 JS
unit tests; web ESLint and TypeScript/Vite build; 8/8 Chromium tests. The replay
validator checks 15,162 cutoffs and 600 shuffled revisits; the context auditor
checks 700 weather cutoffs and 14 track boundaries. The end state reports
39/57/52 stint segments. No model-performance, 60 Hz, tyre-grip or live-data
claim is made.

## Latest milestone — shared-clock telemetry comparison (partial P3)

The comparison foundation starts at source SHA
`89351502ccb6389c25886d18022430f2ce6319f8`; commit
`2ac01012c780552f26bd9504f88c9cac87541000` is pushed. The UI/API integration
starts from docs checkpoint `10b53fd4905a6a22ad94ac249dc9632ce016845e`;
implementation commit `43e12407a7f13e02b0eb6d6a3fc0206442ca5816` is pushed and
remote-verified. Every commit uses the Aymen Jedidi repository identity and
has no assistant coauthor trailer.

OpenF1 session 9912 VER #1 L50 and NOR #4 L50 contain 318 and 309 in-lap
samples, bounded to 320 and 311 points. Trapezoidal speed integration yields
estimated distances 5,746.062 m and 5,751.324 m. A 5 m common grid has 1,150
points; B−A delta ranges −0.374 to +0.212 s and ends at −0.234 s. This is a
two-lap descriptive result, not a performance claim. Source timestamps and
distance are approximate; source query hashes and the full raw artifact remain
available locally.

The API serves a projected 200,119-byte chart payload from the 847,619-byte
hash-validated ignored artifact and makes no provider requests. The web panel
shows both speeds and B−A time. Its cursor derives from the same canonical
`RaceState.session_time_seconds` used by map and timing; exact seeking, playback
and out-of-lap hiding pass a real Chromium test. Python tests pass 57/57 with
one existing deprecation warning; Ruff and 18-file mypy pass; five JS unit
tests and nine Chromium tests pass; frontend lint and build pass. The chart was
visually inspected at the reference lap start. Reproduction commands, source
links, formulas, failure/fix history and artifact hashes are in
`DISTANCE_ALIGNED_TELEMETRY.md` and `TEST_EVIDENCE.md`.

## Latest milestone — historical qualifying Prediction Lab (partial P4)

Starting source SHA is `bd67b199a189fed6adc604a5130638b9c34b18c6` on the
cleanly synchronized `feat/foundation` branch, apart from the two preserved
untracked user helpers. This milestone adds a source-session feature registry
and cutoff audit, a SHA-verified local artifact API, an integrated historical
Prediction Lab page, API/UI tests, and the full documentation set. Implementation
and required docs are committed together in `9f928361c9c7fdf59a2e685dc2994137cf942e35`.
It is pushed to `origin/feat/foundation`; `git ls-remote` returned the exact
same SHA. A follow-up documentation commit records the verification. The
repository owner is the commit author; there is no assistant coauthor trailer.

The page is historical, not live. It reads the existing 71-event mixed-source
dataset benchmark artifacts. Inputs are eight FP1/FP2/FP3 pace features; Ridge
is selected with 2024 validation and 2025 remains the held-out set. The API
returns each model's predicted rank and actual rank for retrospective
evaluation, while omitting Q1 target values and raw classification fields.
The actual score is labeled retrospective in the UI.

The audit records 1,418 scheduled qualifying-start rows and the allowed source
sessions/units. Individual practice feature timestamps and provider
publication times are absent, so this cannot establish their exact
availability instant. The UI states this directly. Dataset hash:
`eef5a7277d2f62fdf263e94cadbc7a5f5c38cd6acdbea9dc00549d5caef37fd8`;
regenerated predictions hash:
`88195b26ef5f3f5ab86d7b8a906233e7b0c6ef1af05401fc9f74d3afe91d011b`.
2025 Ridge MAE is 3.2433 versus FP3 at 3.3141; paired delta is −0.0708 with
95% interval [−0.2934,+0.1587], which crosses zero. There is no reliable
superiority or probability claim. Exact reproduction and tests are in
`PREDICTION_LAB.md` and `TEST_EVIDENCE.md`.

## Latest milestone — phase-aware qualifying snapshots (partial M5/P4)

Starting source SHA: `d60c36f77295075bd50a1950ccabefc7eb5022b9`.
Implementation and required documentation are committed together in
`8a2c06c898e93f0083058a7abb3bcbd5b3f9b606`, pushed normally to
`origin/feat/foundation`; `git ls-remote` returned the exact same SHA.
The owner is the author and there is no assistant coauthor trailer. This
adds three retrospective forecast moments to the Prediction Lab: after FP1,
after FP2 and before qualifying. The API validates phase feature allowlists
and checksums and returns predicted ranks, actual ranks for scoring, and the
event's scheduled practice-end cutoff. It makes no provider request.

The experiment filters the 1,418-row mixed-source dataset to its 1,038 OpenF1
rows from 2023–2025. Dataset SHA-256 is
`eef5a7277d2f62fdf263e94cadbc7a5f5c38cd6acdbea9dc00549d5caef37fd8`;
canonical cached schedule SHA-256 is
`af8ce323bb62591d925fded4fdaf696276921a305bb26fbc970573579d82734d`.
FastF1's 2022 schedule was unavailable offline, so the phase study keeps one
provider across all splits: 2023 train, 2024 validation/model selection and
2025 holdout. This leaves 16 training weekends.

| Phase | Eligible train / validation / test rows | 2025 selected/baseline MAE | Ridge − baseline and 95% event interval |
|---|---:|---:|---:|
| After FP1 | 275 / 325 / 319 (16 / 18 / 18 events) | Ridge 3.6736; FP1 3.7245 | −0.0508 [−0.1676,+0.0628] |
| After FP2 | 310 / 333 / 351 (16 / 18 / 18 events) | Ridge 3.4827; FP2 3.6802 | −0.1975 [−0.4056,+0.0218] |
| Before qualifying | 311 / 342 / 354 (16 / 18 / 18 events) | FP3 3.3141; Ridge 3.3100 | −0.0041 [−0.2617,+0.2626] |

Ridge is selected on 2024 for FP1 and FP2; FP3 baseline wins pre-Q validation.
Every reported 2025 Ridge comparison interval crosses zero. Missing measured
practice baselines are excluded within their phase; no lap pace is imputed.
An audit removed an unintended shared-preprocessing FP3 requirement from the
earlier phases; the experiment and metrics above were regenerated using only
the selected phase baseline for cohort eligibility.
The cutoff is scheduled practice end, **not** the exact provider publication
time. This remains offline historical work, not a live prediction claim.

Verification: 65 Python tests passed in 3.99 s (one existing Starlette/httpx warning),
Ruff and scoped mypy passed, 5 frontend unit tests passed, TypeScript/Vite
build and ESLint passed, and 10 Chromium tests passed in 23.8 s. The screenshot
is `data/processed/browser_tests/results/replay-Prediction-Lab-labe-7122e-tes-validation-from-holdout-chromium/prediction-lab-holdout.png`.
Exact commands, complete metric tables and generated artifact hashes are in
`QUALIFYING_PHASES.md` and `TEST_EVIDENCE.md`.

Phase rankings are relative to the eligible phase cohort: `predicted_rank`
and `actual_rank` are consecutive ranks within the retained drivers. The API
projects raw final classification into a separate `qualifying_position` for
retrospective scoring and omits raw `q1_gap_pct`/`final_position` field names.
The UI labels leader-hit and top-three-overlap metrics as eligible-cohort
metrics. Because phase cohorts differ, their MAEs alone do not establish
improvement as more weekend information arrives; that comparison requires a
shared-cohort analysis. Official classification and eligible rank can differ
when a classified driver lacks the measured practice baseline.

The phase artifact loader now checks per-driver coverage for every model,
rank permutations, manifest cohort counts, event metrics recomputed from
rank predictions, summary reconciliation, and bootstrap point estimates,
event counts and interval-bound validity. Synthetic regressions reject
a removed model row despite a refreshed checksum, an inconsistent summary
despite a refreshed checksum, a future-session feature registry, a source/Q
schedule mismatch and a cohort made too small after target filtering. These
checks validate artifact consistency; they do not prove provider publication
times or prediction calibration.

## Known failure and risk matrix

| Issue | Evidence | Effect / next handling |
|---|---|---|
| FastF1 uncached archive access | F1 timing URL HTTP 401 | Use OpenF1 historical data, keep source labels and raw hashes |
| Mixed provider best-lap definitions | FastF1 lap filter vs OpenF1 `session_result`; 2025 Monza matched exactly on available pairs | Extend overlap audit beyond one event; use common eight fields |
| Q1 pace proxy vs final Q classification | Pipeline target/label definitions | Report Q1 pace separately from final order; the phase model is retrospective and not a full Q1/Q2/Q3 simulator |
| Practice result timing | OpenF1 scheduled date_end is available, but per-result publication timestamps are absent | Call the cutoff scheduled practice end; do not claim exact as-of/live availability |
| Limited uncertainty evidence | 18 held-out events; paired interval crosses zero | Avoid superiority or deployment claims |
| Team names and driver acronyms as identifiers | Current row schema | Audit transfers, substitutions and renamed constructors before production |
| Approximate replay geometry | OpenF1 positions have arbitrary origin and unknown unit; trace is VER lap 3 | Show coordinate/quality labels; do not call the trace surveyed or precise |
| Repeated stopped-car locations | Provider may repeat constant points after a DNF/DNS | 15-second identical-coordinate streak now hides the map point; heuristic may hide a legitimate stationary car; no retirement time inferred |
| Optional historical pit resource | Monaco 2023 `pit` HTTP 404 | Builder/state/UI now expose missing capability; pit duration/count truth remains unavailable |
| Global track status | 14 accepted signals across three sessions; endings/restarts remain non-green meanings | Other message phrases are unmapped; status can remain at the latest source signal |
| Weather interpretation | 350 OpenF1 historical readings; rainfall is presence only and 120 s UI freshness | Do not infer wet grip, intensity or conditions between observations; weather calibration remains future work |
| Partial motion and geometry | Backend state is sampled at 5 Hz; a short transform runs only during playback; outlines are one measured lap trace | Browser checks pass; surveyed geometry and measured rendering/performance coverage remain |
| Estimated telemetry axis | Integrated distance from sampled speed and approximate lap start; one Monza pair in the UI | Cursor follows canonical replay time; axis is not GPS/surveyed distance, and broader event/channel coverage remains |
| Browser dependency audit | Production audit clean; full audit has seven high advisories in shadcn development CLI chain | CLI is dev-only; suggested fix is major downgrade and was not applied |
| Null Brazil records | STR stint has no start, HUL DSQ lap total null, ALB location empty | Preserve gaps and coverage; do not inject final labels or synthetic coordinates |

## Next three actions

1. Continue P2 with fuller circuit geometry and measured rendering performance.
2. Expand shared-clock telemetry beyond the Monza reference pair and broaden
   qualifying provider overlap checks.
3. Preserve feature publication timestamps and validate phase snapshots with
   a 2026 walk-forward before calibrated prediction research; then build the
   independent strategy simulator, what-if, live and 3D phases in locked order.

For tutoring, read `QUALIFYING_PHASES.md`, `PREDICTION_LAB.md`,
`AGENT_WORKLOG.md`, `IMPLEMENTATION_ATLAS.md`, `ML_EVALUATION.md`,
`TEST_EVIDENCE.md`, `DATA_CONTRACTS.md`, `DECISIONS.md` and
`GLOSSARY_FOR_LEARNING.md` after this page. The locked scope remains
`SOL61_MASTER_EXECUTION.md`; a passing ML benchmark will not finish it.


## Latest P2 worktree — geometry, focused trail and observations

Starting source/last published checkpoint: `1a5b7b4fa64ae3ceab0ab7cb6957c2331a5ce7b6` on
`feat/foundation`. The implementation is committed as `132e3aaff34f4c805485e54bbef24f39025aab03`, pushed normally to `origin/feat/foundation` and remote-verified.
P1/P2 remain partial; strategy, what-if, live/radio and 3D remain not started.

Done in source: typed approximate `CircuitGeometry` selection from one complete
measured driving line with source/lap hashes, normalization, diagnostics and
explicit missing physical dimensions; three real cached packs rebuilt; extracted
memoized SVG map; selected 12-second source trail and estimated displacement
heading in the canonical state response via optional `focus_driver`. Key files:
`session/geometry.py`, `session/location_history.py`, `session/openf1_replay.py`,
`api.py`, `components/TrackMap.tsx`, `lib/circuit-geometry.ts` and
`apps/web/benchmarks/`. Full file/algorithm map is in `IMPLEMENTATION_ATLAS.md`.

Real trace audit `data/processed/replay_packs/geometry_audit.json` selects
Monza driver 30 lap 7 (168 source points), Monaco driver 16 lap 54 (191), and
Brazil driver 31 lap 52 (166). Coordinates/arc lengths are unknown provider
units. The source-lap origin is estimated; pit lane, physical dimensions,
surveyed geometry and official timing line are not implemented. The trail
ends at the existing canonical position and splits dropouts/jumps; its arrow
shows recent displacement, not measured chassis orientation.

Current checks: 13 new geometry tests plus 5 existing focused tests and 8
frontend unit tests pass; frontend build/lint pass. All 11 browser scenarios
pass in 33 seconds. Offline CLI rebuild, replay/context validators and 360 real
trail probes pass. Final full Python/static verification passed (92 Python tests). Baseline browser
report `data/processed/browser_benchmarks/replay-performance-2026-10-16T16-32-00-868Z.json`
records no page exceptions or sampled panel clock disagreements over four
seconds/session. RAF p95 33.3/16.8/33.3 ms and request p95 9.02/6.75/16.04 ms
are Monza/Monaco/Brazil local development observations. Baseline predates final
map/trail source; no painted FPS or causal improvement claim follows.

Reproduction: existing local API/web launch instructions still apply. Choose
one of three supported races, select a driver, play/pause and seek; the map
shows a quality-marked trailing path and movement arrow when connected current
movement exists. Opt into observations with `cd apps/web && npm run benchmark:replay`.
See `REPLAY_GEOMETRY_AND_PERFORMANCE.md` for commands, provenance, evidence and
remaining gaps. Next: expand telemetry coverage and evaluate
licensed physical circuit geometry sources before declaring the P2 gate done.

Final idle browser artifact:
`data/processed/browser_benchmarks/replay-performance-2026-10-16T16-46-32-467Z.json`,
SHA-256 `2c16efc9ec43e43ed6dcd1b461afa7c1bee527ee09928cd2db89eac218764477`.
Monza/Monaco/Brazil callbacks/s: 59.08/59.54/60.00; interval p95:
16.7/16.8/16.7 ms; local state-request p95: 11.49/8.89/7.05 ms.
All eight panel clocks agreed, no long-task entries; twelve seek observations
range 47.30–171.34 ms. An intermediate 16:45 report overlapped validator
workload; the 16:46 run was idle. These are bounded local development
observations; differing source/features/packs preclude causal speedup claims.

Offline checks: `.venv/bin/python -m f1_racelab.session.openf1_replay --all --offline`;
`.venv/bin/python -m f1_racelab.session.validate_replay --all`;
`.venv/bin/python -m f1_racelab.session.validate_context --all`. Monza/Monaco/
Brazil replay checks pass 4,120/6,149/4,893 cases plus 200 shuffled seeks each;
seek p50/p95 ms are 1.356/3.360, 1.444/3.617 and 1.319/2.962.
Context validation and 360 real source-trail QA probes pass. Browser
`npm run test:e2e`: 11 scenarios passed in 33 seconds.

Temporal detail: measured trail vertices are at or before requested time `t`.
The canonical estimated endpoint may use a later source sample as the existing
historical interpolation bracket; this is retrospective reconstruction, not
proof that data had been published live by `t`. Without `focus_driver`, the API
returns strict canonical `RaceState` schema 3. Focused `location_context` is a
view extension of that same state response; it does not change the canonical
state schema or create another position/clock authority.

Final integrated checks (all exit 0): `uv run pytest -q` — 92 passed in
6.87 s, one upstream Starlette/httpx deprecation warning;
`uv run ruff check src/f1_racelab tests` — clean;
`uv run mypy src/f1_racelab/session src/f1_racelab/api.py src/f1_racelab/data/openf1_qualifying.py --ignore-missing-imports`
— 16 source files, no issues. In `apps/web`, `npm run test:unit` — 8 passed;
`npm run build` and `npm run lint` passed. Build JS is 434.63 KB
(142.33 KB gzip), CSS 78.65 KB (15.55 KB gzip). Milestone source commit `132e3aaff34f4c805485e54bbef24f39025aab03` was pushed normally to
`origin/feat/foundation`; `git ls-remote` returned the identical SHA.


### P2 publication proof

Implementation commit `132e3aaff34f4c805485e54bbef24f39025aab03` includes source, tests and all eight
required milestone documents. `git push origin feat/foundation` succeeded;
`git ls-remote origin refs/heads/feat/foundation` returned the same SHA.
Author: Aymen Jedidi; no assistant coauthor. Generated evidence remains local
and ignored; the two unrelated user feature helpers remain untouched.
Next: extend shared-clock telemetry beyond the Monza reference pair.


## Published P3 checkpoint — three-session six-channel telemetry

Starting published source `acff2d86ba79ef9dc23c20ac3070d54a989bab8e`, branch `feat/foundation`.
Implementation and correction are committed and remote-verified on `feat/foundation`.
The previous checkpoint's 92 Python / 8 frontend unit / 11 browser results are
baseline evidence, not proof for this milestone.

Current source introduces explicit Monza #1 L50/#4 L50, Monaco #1 L40/#31 L40
and Brazil #1 L52/#31 L52 selections; stronger comparison artifact math/grid
contracts; six source-labelled channel definitions; null-aware/step-wise values
and cursor coverage handling. Offline catalog build, full API channel projection,
six-channel UI and final new artifacts now pass integrated checks. Key paths are
`telemetry/artifacts.py`, `contracts.py`, `openf1_lap_comparison.py`, `api.py`,
`lib/telemetry-comparison.ts` and `components/TelemetryPanel.tsx`.

Speed-integrated distance remains estimated in metres. Continuous channels are
speed/throttle/RPM; brake source values, gear and DRS codes remain discrete.
Null source data stay unknown. Canonical reference-A lap time determines the
shared cursor and it disappears beyond shared grid coverage rather than
freezing at a shorter lap's tail. Delta is elapsed B−A seconds. No independent
telemetry clock or surveyed geometry is introduced. Missing Monaco pit source
means no pit-in-clean proof; tyres, fuel, traffic and weather are not controlled.

Next: publish the verified source/docs checkpoint. Broader arbitrary lap/driver selection,
sector/corner bands, cross-layout comparisons and ghost laps remain incomplete.
Full milestone detail is maintained by root in `DISTANCE_ALIGNED_TELEMETRY.md`.

Additional current contract evidence: 16 focused distance-alignment tests pass
and scoped Ruff passes, including eight serialized-contract mutation cases,
two fractional gear/DRS rejection cases and one missing-channel case. The
builder rejects fractional discrete codes instead of silently truncating them
with `int()`. The previous real Monza artifact validates against the stricter
contract. API projection exposes all aligned channels and lap-quality metadata
while omitting the large raw `lap.points` arrays; all three-session builds
and integrated checks pass.

Verified reproduction: `uv run python -m f1_racelab.telemetry.openf1_lap_comparison --all --offline`
completed from cached data; log `data/processed/telemetry_comparisons/catalog_build.log`.
JSON, `.qa.json` and PNG files share basenames under that directory:
`monza-2025_driver_1_lap_50_vs_4_lap_50`,
`monaco-2023_driver_1_lap_40_vs_31_lap_40`,
`brazil-2024_driver_1_lap_52_vs_31_lap_52`.

| Session | JSON bytes | 5 m grid points | Common end m | End-grid B−A s | Maximum source gaps A/B s | Pit source |
|---|---:|---:|---:|---:|---|---|
| Monza | 847,715 | 1,150 | 5,746.06 | −0.234 | 0.799 / 0.799 | Cached, checked |
| Monaco | 547,035 | 656 | 3,279.04 | −0.184 | 0.640 / 0.520 | Unavailable; pit-in unverified |
| Brazil | 669,987 | 849 | 4,241.19 | +0.252 | 0.560 / 0.560 | Cached, checked |

All six channels are nonnull at every aligned grid point for both laps in
these artifacts; null handling remains tested for incomplete future inputs.
Source hashes were checked directly against 4/3/4 raw cached resources
(Monza/Monaco/Brazil). Artifact SHA-256 values:

- Monza: `9bc3aa5ea7750541deff8d10a4f84f8f228e0c5e372f85692e1923821d8dfea6`.
- Monaco: `5ac531b5e3ada9e3c90a3e0e86e27c169283163ab5328904d2b71d47f558b0d5`.
- Brazil: `774191e671021aac0519452d771f9395d68e5ae1a6f4b929ec03b8f0a2c33998`.

Final checks: `uv run pytest -q` — 104 passed in 4.26 s, one upstream
Starlette/httpx warning; `uv run ruff check src/f1_racelab tests` passed.
`uv run mypy src/f1_racelab/telemetry src/f1_racelab/session src/f1_racelab/api.py --ignore-missing-imports`
passed, 20 source files. In `apps/web`, `npm run test:unit` — 13 passed (after review correction);
`npm run build` and `npm run lint` passed. Build JS 452.63 KB (148.05 KB gzip),
CSS 79.61 KB (15.71 KB gzip). `npm run test:e2e` — 14 passed in 39.2 s,
including exact six-channel cursor assertions for all three races and mobile;
Monaco/Brazil PNG plots and mobile panel screenshot were visually inspected. Source milestone `5bce32930dfaa802c6ec1c7a54e1a0f7ffce0cf9` was pushed;
corrective review publication is pending.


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

## Latest milestones — P5 Strategy Lab, P6 What-If, P8 3D Circuit, P7 Live WebSocket

**Status at 2026-10-17 UTC:** P5 through P8 are implemented and pushed to
`origin/feat/foundation`. The product now has a race strategy simulator,
what-if counterfactual branching, a Three.js 3D circuit viewer, and a
simulated-live WebSocket fan-out with React reconnect hook.

### P5 — Race Strategy Simulator and Lab (commit 5c87a8a + docs 9ec138a)

**What is done:**
- `src/f1_racelab/strategy/models.py`: `TyreCompoundModel` (quadratic
  degradation + warm-up offset, per-compound), `FuelModel` (linear gain
  per lap), `PitModel` (fixed cost + variable lane time), `RaceSpec` (driver
  number, total laps, compounds, pitstop plan); calibrated dicts for
  monza-2025/monaco-2023/brazil-2024.
- `simulator.py`: deterministic lap-by-lap `simulate_race()`; traffic heuristic
  (TRAFFIC_WINDOW_S=2.0, TRAFFIC_PENALTY_S=0.3); all output
  `estimation='simulated'`; frozen Pydantic `SimulatedLap` model.
- `optimizer.py`: `enumerate_strategies()` 0/1/2-stop combinations,
  `compare_strategies()` sorted best-first, `best_strategies(n=5)`.
- `monte_carlo.py`: `MCWorld` shared-noise-per-world technique;
  `mc_compare()` P5/P50/P95 + win fraction; seeded random, deterministic.
- `calibration.py`: OLS tyre degradation after fuel trend removal;
  pit model stats; `sanity_check_monza()`.
- API: `GET /api/v1/strategy/{slug}/info`, `POST /compare`, `GET /best`,
  `POST /montecarlo`.
- React (`StrategyLab.tsx` + `StrategyLab.css`): 3-tab panel
  (Best Strategies / Custom Compare / Monte Carlo with compound badges, pit
  stop editor, results tables, simulation limits disclosure).
- Tests: 24 tests (all units and integration); 147 Python tests total.

### P6 — What-If Counterfactual Branch (commit f76d8b6)

**What is done:**
- `src/f1_racelab/strategy/whatif.py`: `BranchLap` (estimation=
  'historical'|'simulated', is_fork_lap flag), `BranchResult` (paired
  timeline + delta), `branch()` function.
- `branch()` algorithm: load measured laps 1..fork_lap from replay pack
  (historical); run full simulation for each strategy (simulated); discard
  simulated prefix; re-root cumulative time at fork boundary.
- API: `POST /api/v1/strategy/{slug}/whatif` → returns full timeline pair,
  delta, `counterfactual_is_faster`.
- React (`WhatIfLab.tsx` + `WhatIfLab.css`): fork-lap / driver-number controls,
  side-by-side strategy editors, summary cards, SVG lap-time bar chart
  (blue=actual, orange=CF, dashed=fork line), SVG cumulative gap chart
  (green=CF faster, red=CF slower), simulation limits disclosure.
- Tests: 13 tests; `test_earlier_pit_is_faster_than_actual_at_monza` fixed to
  fork_lap=30 (fork_lap=20 is not profitable at Monza due to Hard baseline
  offset of +0.30s).

### P8 — Three.js / React Three Fiber 3D Circuit Viewer (commit fbd4b68)

**What is done:**
- `apps/web/src/components/Circuit3D.tsx` + `Circuit3D.css`.
- `normalizePts()`: provider XY → [-5, 5] Three.js world space.
- `buildSpline()`: `CatmullRomCurve3` (closed, centripetal alpha=0.5).
- `TrackRibbon`: `TubeGeometry` (200 segs, radius 0.18, 8-sided) → `#2a2a2a` material.
- `projectOnSpline()`: 200-sample grid nearest-point; height 0.3 above track.
- `CarDot`: `sphereGeometry` + `meshStandardMaterial` with team color and
  emissive glow; `useFrame` lerp animation.
- Camera: Top (fixed overhead perspective) / Orbit (`OrbitControls`).
- Lazy Canvas mount: placeholder button → `Canvas` to avoid R3F init cost.
- Rendered below `TrackMap` in `App.tsx` workspace grid.
- Dependencies: `three@0.186.1`, `@react-three/fiber@9.8.2`,
  `@react-three/drei@10.7.9` (added to `package.json`).
- No official F1 car models; generic spheres per AGENTS.md license guidance.
- TypeScript fix: `DriverState` in `Circuit3D` uses `[key: string]: unknown`
  index signature to avoid type collision with `App.tsx`'s own `DriverState`.

### P7 — Simulated-Live WebSocket Fan-Out (commit f3098cb)

**What is done:**
- `src/f1_racelab/live/__init__.py` (empty), `src/f1_racelab/live/ingest.py`.
- `LiveSession`: asyncio 0.5s real-tick loop; `SIMULATED_LIVE_BADGE` in every
  snapshot; subscriber queues (maxsize=4); slow-client drop; last snapshot
  delivered to reconnecting subscribers; `speed` clamped 0.1–16.0×.
- `LiveSubscription`: async context manager / async iterator per subscriber.
- `LiveRegistry` singleton per session slug; `get_or_create()` idempotent.
- API: `WS /ws/live/{slug}?speed=1.0&start=0.0` WebSocket fan-out;
  `GET /api/v1/live/{slug}/status` → `{session_slug, running, mode, subscriber_count}`.
- React hook (`apps/web/src/lib/use-live-session.ts`): `useLiveSession()`;
  exponential backoff reconnect (1→30s); badge + subscriberCount state;
  periodic `/api/v1/live/{slug}/status` poll every 5s.
- Tests: 7 async pytest tests; 167 Python tests total.

### Test summary at P7 commit (f3098cb)

```
uv run pytest -q        → 167 passed
cd apps/web && npm run build → clean; ~1,410 KB JS (Three.js bundle)
```

All four milestone commits are pushed to `origin/feat/foundation`.

### Updated "Not done" list

- After-FP1/after-FP2 live forecasts; per-feature observation-time lineage;
  probability calibration.
- Fuller physical circuit geometry and measured rendering performance.
- Retirement-time handling; cross-year/sector telemetry.
- Wider driver car_data caching.
- Walk-forward 2026 evaluation; provider publication timestamps.
- Camera-follow mode for 3D viewer (currently Top/Orbit only).
- E2E Playwright tests for Strategy Lab, What-If Lab, 3D, and Live panels
  (all require backend running with a pack).
- Real-time OpenF1 live adapter (adapter interface present; no credentials).
- CI and storage/schema-export hardening; P0 gate.

## Latest milestone — walk-forward ML, data-quality audit, layout repair (2026-10-29)

**Done (verified)**: walk-forward ensemble with Monte Carlo rank probabilities
(`ML_WALKFORWARD.md`), API + Prediction Lab `ForecastPanel`, `data/quality.py`
audit, hardened OpenF1 client, replay grid and mobile top-bar fixes.
**Evidence**: 184 Python tests, 16 web unit tests, 15/15 Playwright, real-data
run of 36 evaluated events. Pooled MAE −0.274 [−0.544, −0.042] vs latest practice;
Brier pole 0.0374 vs 0.0484 uniform; coverage 89.5% vs 80% nominal.
**Not done / caveats**: pole-hit not improved (0.167 vs 0.222 in 2025); no race
model; sprint weekends excluded; publication time still unproven; 3 pre-existing
lint errors. **Reproduce**: commands in `ML_WALKFORWARD.md`. **Plan**: `ENHANCEMENT_PLAN.md`.

### Addendum (2026-10-29, later): pipeline, 2026 data, race-history chart
Done and verified: `data/pipeline.py` (+manifest, quality gate), 2026 ingestion (12 weekends),
`/timeline` endpoint and `PositionChart`, lint clean, 191 Python tests, 16/16 Playwright.
**Key finding:** the walk-forward models do **not** beat latest-practice ranking in 2026
(new regulations): ensemble +0.052 [−0.030, +0.136] MAE over 12 events. Pooled 48-event gain
−0.192 [−0.404, −0.015] comes from 2024–2025. Not tuned on 2026 by decision. Still not done:
race model, sprint weekends, `observed_at`, router refactor, regime-aware model.

## ML/DL/CV mandate — status (2026-10-29, updated)
**Done and verified:** shared ML infrastructure (`ml/common/*`); Race Pace dataset/benchmark/UI/service; audit
(`ml/pace/audit.py`), strict decision-time protocol (`strict.py`), versioned `POST /api/v1/pace/predict` with
SHA-256, schema and library-version checks; CI workflow; README status table; ruff clean; 214 tests pass.
**Honest result:** LightGBM's pooled gain over last-lap persistence is -0.018 s, CI [-0.057, +0.029]: not
significant. Against a fair decision-time baseline (persistence + post-in-lap rule) it is -0.059 [-0.133, +0.017]
and tied on green-clean laps. Raw 80% intervals cover 75%; chronological conformal correction reaches 80%;
safety-car laps are unusable (5% coverage). 362 of 593 large green-lap errors are unexplained and kept.
**Bug found/fixed:** the served model could not be unpickled outside the benchmark process.
**Strategy Lab opt-in ML pace overlay (gate G) is done, with a flat rollout caveat.
**Not done:** a UI for the prediction endpoint itself, Driver DNA (needs
PyTorch), RaceVision (dataset rights unverified), Overtake Intelligence, Neural Qualifying extension, Radio
Intelligence. mypy is clean (102 errors cleared: 74 by config for untyped libraries, 28 fixed) and blocking in CI. 8 older commits carry assistant co-author
trailers; history is not rewritten. Reproduce: commands in `docs/research/RACE_PACE_INTELLIGENCE.md`.

## Driver DNA (2026-10-29)
Done: dataset (1,749 laps, 3 races), protocol, handcrafted/LightGBM/TCN/contrastive evaluations, read-only API and UI,
`docs/research/DRIVER_DNA.md`. Result: teammates separable at about 0.80-0.90 vs 0.51 majority (controls ruled out pace
and stint position); cross-circuit identity 23-40% vs 9% chance (TCN 39.8%); TCN not clearly better than logistic on handcrafted
features. Not done: more sessions, a deployed model, embedding explorer. torch is optional: `uv sync --extra dl`.

## RaceVision and Overtake Intelligence (2026-10-29)
RaceVision: **blocked**, no licensed camera dataset, no code, no results (`docs/research/RACEVISION.md`).
Overtake Intelligence: done and evaluated (not UI): LightGBM beats a gap-only logistic on Brier by 0.0079 [0.0056, 0.0105]
with AUC 0.936 on 22,637 scored pairs; most skill is the gap itself; isotonic calibration did not help.
Remaining mandate items: Neural Qualifying extension, Radio Intelligence, UI for Overtake, model/dataset cards for
the new modules, mypy triage.

## Neural Qualifying (2026-10-29, exploratory)
MLP and regime-shrinkage variants evaluated on the same 48 events: none significantly beats the existing ensemble; in 2026
nothing beats latest practice. Not served. See `docs/research/NEURAL_QUALIFYING.md`.

## Radio Intelligence and model cards (2026-10-29)
Radio: **blocked** (protected audio, nothing downloaded), `docs/research/RADIO_INTELLIGENCE.md`. Consolidated model/dataset cards:
`docs/research/MODEL_CARDS.md`.

## Engines layer (2026-10-29)
DuckDB/Spark/pandas run the same SQL transformations with equivalence tests, engine-declaring registry, one-command CLI, Delta
round trip, MAPE/bias. pandas is fastest at 83k rows. Databricks not tested. See `docs/research/ENGINES.md`.

Issue #2 dependency observation: the unchanged `npm ci` reported 25 audit
findings (7 high). `npm audit --omit=dev --json` reports two high dependency
findings, Vite and Zod. The production web image serves static assets through
Nginx; this is not an exploitability assessment or a clean dependency audit.
No automatic/force dependency rewrite was applied in the agent-study branch.
A separate dependency review remains, including the provider advisories listed
in npm audit (GHSA-mrhx-c7xc-m3w5 and Vite's current advisory set).

Final production proof: API image
`c848c19b6ce9663bacc2b81ec53b8a8be97dda977d2f850b36688e4ab397defa`,
web image `5c01fceca377f6c3b6168922367b7c3d31b03be843226ecb6977c32487e5b1ad`.
`docker compose build api`, `docker compose build web`, and
`docker compose up -d --wait api web inference` pass. All optional profile
configuration validates. `scripts/smoke_compose.py --require-data --require-model`
passes all three real packs, preserved actual model inference and Nginx
simulated-live WebSocket. Full production Chromium **25/25 in 33.4 s**.
An isolated `docker run --network none --read-only --tmpfs /tmp` with no mounts
returns all 32 paired cases from the bundled artifact, with DuckDB/model/data
absent. Rendered screenshots: `docs/images/agent-paired-{desktop,mobile}.png`.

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

The paired-agent interface now shows the full frozen PR #1 candidate revision from the saved protocol and warns that later PR changes were not evaluated. The 6/16 result is for `5a95ba26395cf8f7395a8396297409db17ebe02e`, not subsequent correctness revision `3476708dc44f1e1a27bcc6eb3eea75482bbb2e5c`. This is a provenance clarification, not a new LLM run.

## APEX Phase II follow-up checkpoint · 2026-12-01

The Phase II branch starts from APEX `b3166dc514133140b5c98440d215c8e8f110c57e`. The independent baseline is 56/100, with no new independent score assigned. The earlier status above describes its historical checkpoint. Use the [Phase II matrix](FEATURE_COMPLETENESS_MATRIX.md) for the updated state.

**Current demo.** With local cache data, build result JSON via `.venv/bin/python -m f1_racelab.session.classification` and refresh eligible telemetry via `.venv/bin/python -m f1_racelab.telemetry.lap_library --all --offline`. Serve via the README Compose instructions or the production preview documented in [Test evidence](TEST_EVIDENCE.md). Open Archive, filter 2024, and select São Paulo to inspect its classification and roster. In Monza, seek to the Norris pit chapter, save its moment, follow the closest timed pair, then open the 3D Follow camera. In Telemetry use Stack driving inputs and Jump to reference lap. In Strategy Lab verify that zero stops yields no verified dry plan, then use Unrestricted simulation to inspect the same case.

**Real coverage.** Three local OpenF1 replay packs, 60 cached race classifications, 2,232 accepted and 1,397 rejected telemetry laps from 57 eligible driver-session pairs, and 288 metadata-only radio markers. Zero authorized historical recordings. A 495-session discovery audit spans 2023–2026. The three preserved replays remain the only ready core packs. The local Parquet QA artifact and deterministic request plan are documented in [Data platform](DATA_PLATFORM_ARCHITECTURE.md).

**File map and decisions.** See [Phase II](APEX_PHASE_II.md), [FIA and inventory gate](SPORTING_REGULATIONS.md), [canonical time and bookmarks](RACE_THEATER.md), [3D and fidelity](CIRCUIT_3D_ARCHITECTURE.md), [radio grants](TEAM_RADIO_ARCHITECTURE.md), and [implementation atlas](IMPLEMENTATION_ATLAS.md). The backend distinguishes historical results, simulated timing and authorization. The frontend uses committed replay state and marks approximate geometry. Driver and team identity is scoped to each cached weekend.

**Remaining.** Standalone drivers, teams, championship and Pit Wall, broader authorized media and historical sessions, hardware performance, a scheduled backfill platform, Kafka evaluation, and new model validation remain open. No merge or deploy was authorized. The research results and negative findings described above are preserved.

## Project Overdrive creative milestone

`feat/overdrive-creative` begins at `cf29edd`. Tracklight is implemented across a visual home, drivers and teams, a full-stage spectator theater and an original circuit diorama. Replay, Engineer mode, telemetry and metadata use the existing data contracts. Race discovery and profiles cover Monza 2025, São Paulo 2024 and Monaco 2023. Real results and teammate comparisons are specific to each event. The 3D models illustrate replay positions, and all six camera modes act on presentation.

The original reference collage was unavailable. Generated editorial illustrations and a generic helmet have explicit provenance. There is no physical circuit survey or verified video and the delivered browser benchmark uses software WebGL. See the [direction and baseline captures](OVERDRIVE_CREATIVE_DIRECTION.md) and the [review, actual recordings, commands and performance evidence](OVERDRIVE_VISUAL_REVIEW.md) before judging visual quality or extending the work.

### Overdrive owner feedback revision

Starts at `72379e5` on `feat/overdrive-creative`. Archive and all three Grand Prix guides have race-specific artwork, circuit context and chapter links. The homepage and gallery add staged motion and credited portraits for every historical roster identity. The constructor view groups real teammates and totals the selected race's recorded driver points where available. Replay markers provide exact-time event disambiguation, while map selection preserves the replay clock. Radio Center adds a listening queue and official publisher links to the three race debriefs. The historical team-radio feeds provide metadata and currently have zero authorized recordings. [Evidence and reproduction](OVERDRIVE_VISUAL_REVIEW.md#owner-feedback-revision)

### Event photography and motion revision

Source `1c0ce0c` on `feat/overdrive-creative`. Real licensed weekend photos now supply the homepage, archive, picker, and race guides. GSAP handles the homepage reveal and scroll depth with Motion handling interactive selection. The driver index has a keyboard-selectable spotlight using the already cleared portraits. The constructor detail shows the expanded team pair and race points. [Current evidence](OVERDRIVE_VISUAL_REVIEW.md#event-photography-and-motion-revision)
