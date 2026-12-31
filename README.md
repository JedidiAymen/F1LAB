# F1LAB

F1LAB is an in-progress Formula 1 race-intelligence workstation: historical
race replay on one shared clock, walk-forward qualifying and race-pace
forecasting with honest baselines and uncertainty, a deterministic strategy
simulator and what-if branches, behind a FastAPI backend and a React/Vite
front end. Live timing is simulated from historical replay. Driver DNA has
real-data neural experiments; RaceVision remains untrained.

## Status at a glance

Real data is OpenF1 (2023-2026) and FastF1 (2022); raw data stays local and
git-ignored (OpenF1 terms are non-commercial, see
[the data contract](docs/DATA_CONTRACTS.md)).

| Area | State | Measured evidence |
| --- | --- | --- |
| Qualifying forecast | Walk-forward ensemble with rank probabilities (`/api/v1/predictions/qualifying/walkforward`) | 2024-25 pooled: 0.27 positions better than latest practice (interval excludes zero). **2026: no transfer** (+0.05, interval includes zero). |
| Race-pace forecast | Next-lap LightGBM, out-of-fold UI (`/api/v1/pace/*`), versioned prediction endpoint (`POST /api/v1/pace/predict`) | 65 scored races, 57,679 green laps. 0.575 s MAE vs 0.593 s for last-lap persistence: **difference -0.018 s, race-clustered 95% CI [-0.057, +0.029], not significant**; persistence is better in 2025. Raw 80% interval covers 75%; a chronological conformal correction reaches 80%. Safety-car laps are out of distribution. |
| Race archive, Theater and Race Control | Three race weekends, shared replay frame, 2D and 3D, bookmarks, close-pair suggestions | Monza 2025, Monaco 2023 and São Paulo 2024. [Race Theater](docs/RACE_THEATER.md) |
| Telemetry Studio | Distance-aligned comparison and stacked driving inputs | 2,232 accepted local laps across 57 driver-session pairs. [Coverage](docs/FEATURE_COMPLETENESS_MATRIX.md) |
| Strategy and What-If | Dry-race tyre eligibility, deterministic pace, Monte Carlo and Monza replay branches | Verified tyre plans depend on source inventory. Timing model calibrated on Monza 2025 only. [Rule sources and limits](docs/SPORTING_REGULATIONS.md) |
| Driver DNA | Three-race telemetry study; handcrafted, TCN and contrastive encoders; API/UI | 1,749 laps. Cross-circuit logistic accuracy falls **38.4% → 19.8%** under train-only normalization; teammate accuracy remains 88.8%. Original neural scores are transductive; no inductive neural result. |
| Overtake Intelligence | Historical walk-forward comparison, calibration and API/UI | LightGBM Brier 0.0329 vs gap-only logistic 0.0407; isotonic calibration did not improve proper scores. |
| Neural qualifying | Evaluated exploratory variants | No reliable gain over existing ensemble; not served. |
| Forecast Debug Agent | Local Ollama evaluations and paired read-only incident replay | [Frozen paired study](docs/research/AGENT_PAIRED_EVALUATION.md): **6/16 correct in both arms**, accuracy change 0 points, family-bootstrap interval [−37.5, +37.5]. Five supported explanations per arm under engineering review. Earlier **2/8** retained separately; scripted reference is not LLM accuracy. |
| Research & reliability | Saved forecast comparisons, season bias, input drift, provenance and agent traces | Reuses inspected experiments; no fresh holdout or live drift claim. |
| Season hub, race reports and games | Animated standings, lap charts, tyres and ratings | 93 races from 2023 to 2026. Leading totals match official points for 2023 to 2025. [Method](docs/SEASON_AND_MOTION.md) |
| Race forecast and live odds | Simulation with learned pace, passing, tyres and event rates | 66 walk-forward races. Better than grid order for top 10 (Brier 0.138 vs 0.148), **not proven for wins or podiums**. Half-distance win odds 0.019 vs 0.030 for position alone. [Method](docs/RACE_INTELLIGENCE.md) |
| Pit wall game, strategy finder, ghost car, race stories | Interactive pages on three races | Decisions and plans are simulated; ghosts use official lap times. [Details](docs/RACE_INTELLIGENCE.md) |
| Radio Center | Historical metadata, source-aware filters, playback adapter | 288 markers across three races. Published clips can play from Formula 1's server with `F1LAB_PROVIDER_RADIO=1`, off by default and for personal use only. [Radio architecture](docs/TEAM_RADIO_ARCHITECTURE.md) |
| Historical data platform | Offline discovery, request planning, Parquet coverage QA | 495 cached OpenF1 sessions audited. Three replay packs available. [Data architecture](docs/DATA_PLATFORM_ARCHITECTURE.md) |
| RaceVision and corner intelligence | Research and source audits | No production camera tracking or validated corner prediction. |

## Race stories

Open the season archive, choose a Grand Prix and jump to a recorded moment. Race weekends include available classifications and driver rosters. Race Theater offers a shared replay clock, a two-driver gap chart, tyre stints and a 3D follow camera. Race Control, Telemetry and Research open directly from the homepage. [Phase II audit and evidence](docs/APEX_PHASE_II.md)

## Race engineering workstation

Race Control keeps the circuit, timing tower, driver inspector and replay controls in view. Explore race trace and lap comparisons from the same timeline, or open **Fork strategy here** in the 2025 Monza replay to compare a simulated pit call with recorded lap timing. See the [desktop and mobile previews and demo steps](docs/RACE_ENGINEERING_WORKSTATION.md).

## Start the containerized workstation

```bash
docker compose up --build --wait api web
```

Open **http://127.0.0.1:8080**. No database, cloud account or LLM download is
required. A clean checkout serves the app and the bundled **actual Ollama
evaluation on synthetic faults** in Research & reliability. Real replay,
telemetry and model artifacts remain local under `data/processed`; absent
artifacts are shown as unavailable. Existing cached artifacts mount read-only.

```bash
docker compose --profile mlops up -d mlflow              # optional, :5000
docker compose --profile observability up -d prometheus  # optional, :9090
docker compose --profile inference up -d inference      # optional, :8001; needs trained model
.venv/bin/python -m f1_racelab.ml.common.reliability      # existing saved pace experiments
.venv/bin/python scripts/smoke_compose.py --require-data # requires all three real packs
.venv/bin/python -m f1_racelab.session.classification # generates three result artifacts from cached OpenF1 rows
.venv/bin/python -m f1_racelab.telemetry.lap_library --all --offline # rebuilds from cached car data
```

Training through the model registry records local provenance and optionally
logs to `MLFLOW_TRACKING_URI`. See [deployment and MLOps](docs/MLOPS_AND_DEPLOYMENT.md)
for resource costs, exact tracking commands, health contracts and limitations.

Rendered production screenshots: [desktop](docs/images/research-desktop.png),
[mobile](docs/images/research-mobile.png). They show saved real-data research
and explicitly labeled synthetic-fault LLM investigations.
The [Driver DNA normalization comparison](docs/images/driver-dna-normalization.png)
shows why the preprocessing protocol changes the cross-circuit result.
The [paired agent replay](docs/images/agent-paired-desktop.png) exposes regressions,
cited tool observations and explanation-support findings.

Model cards, hashes and the research notes are in
[docs/research](docs/research/RACE_PACE_INTELLIGENCE.md); CI runs ruff, pytest
and the web lint, unit tests and build (`.github/workflows/ci.yml`).

Start with [the project status](docs/START_HERE.md), [the execution roadmap](docs/ROADMAP.md)
and [the latest handoff](docs/CHATGPT_HANDOFF.md). The full product scope is in
[the master execution document](docs/SOL61_MASTER_EXECUTION.md).

## Local setup and checks

```bash
uv sync --dev
.venv/bin/pytest -q
.venv/bin/ruff check src tests scripts
```

## Reproduce the qualifying benchmark

The dataset and metric artifacts are stored locally under ignored `data/`.
OpenF1 historical requests are cached and paced. The 2022 part uses existing
FastF1 event files; see [the data contract](docs/DATA_CONTRACTS.md) for
provider lineage and rights caveats.

```bash
.venv/bin/python -m f1_racelab.data.openf1_qualifying --years 2023 2024 2025
.venv/bin/python -m f1_racelab.data.mixed_qualifying
.venv/bin/python -m f1_racelab.models.qualifying_backtest --dataset data/processed/qualifying_mixed_2022_2023_2024_2025.parquet --feature-set common
.venv/bin/python -m f1_racelab.models.qualifying_ablation --dataset data/processed/qualifying_mixed_2022_2023_2024_2025.parquet --feature-set common
```

The experiment covers 71 conventional weekends across 2022–2025. Ridge was
selected on 2024 and scored 3.2433 position MAE on held-out 2025 events,
versus 3.3141 for FP3 ranking. Its paired event uncertainty interval crosses
zero, so the benchmark does not establish a reliable gain. Read
[the evaluation report](docs/ML_EVALUATION.md) and
[experiment register](docs/EXPERIMENT_REGISTER.md) before interpreting results.

## Session timeline foundation

The Python package now has versioned event/state contracts and deterministic
seek logic. A limited real-data sample of 2025 Monza race-control messages can
be built from the local OpenF1 cache:

```bash
.venv/bin/python -m f1_racelab.session.openf1_sample
```

It writes an ignored JSON artifact under `data/processed/replay_samples/`.
The older sample contains messages only; the richer pack below drives the
first interactive Race Control view.

A richer **local offline replay pack** is now available for the 2025 Italian
GP race. It contains 20 drivers, 1,506 discrete events and 198,300 retained
approximate location points. Build and validate it with:

```bash
.venv/bin/python -m f1_racelab.session.openf1_replay
.venv/bin/python -m f1_racelab.session.openf1_replay --session monaco-2023
.venv/bin/python -m f1_racelab.session.openf1_replay --session brazil-2024
.venv/bin/python -m f1_racelab.session.validate_replay --all
```

The pack is ignored by Git. Start the backend and frontend in separate
terminals:

```bash
.venv/bin/uvicorn f1_racelab.api:app --host 127.0.0.1 --port 8000
cd apps/web
npm ci
npm run dev -- --host 127.0.0.1
```

Select Monza 2025, Monaco 2023 or Brazil 2024. The UI provides one shared
playback clock, timing, a provider-derived 2D map and race-control messages.
Monaco's missing pit resource is shown explicitly. Run real-pack browser
checks from `apps/web` with:

```bash
npx playwright install chromium
npm run test:unit
npm run test:e2e
```

See [the three-session evidence](docs/REPLAY_GOLDEN_SESSIONS.md) for exact
source/clock semantics, checks, screenshots and remaining limitations.

## Project Overdrive

The creative preview adds a cinematic race discovery homepage and Grand Prix guides with licensed event photography, a driver spotlight and gallery, a constructors directory, and a scene-first Race Theater. Radio Center provides an authorized listening queue and direct publisher links to race debriefs. Monza 2025, São Paulo 2024 and Monaco 2023 use the existing historical replay packs. Driver profiles link to the selected weekend's replay and analysis. The 3D circuit uses provider geometry and positions with an explicitly labeled illustrative environment. Engineer mode remains available from the homepage and Race Theater.

[Creative direction and assets](docs/OVERDRIVE_CREATIVE_DIRECTION.md) · [Screenshots, recordings and verification](docs/OVERDRIVE_VISUAL_REVIEW.md)
