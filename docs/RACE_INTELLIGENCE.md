# Race intelligence: forecast, live odds, pit wall, strategies, ghosts and stories

Measured 2026-12-31 on real OpenF1 data. All probabilities come from simulation.

## Data

`ml/forecast/fetch.py` fills the local OpenF1 cache at 2.1 seconds per request. `ml/forecast/corpus.py` turns 91 races (2023 to 2026) into `Race` records: fitted pace, tyres, pit loss, grid, qualifying gap, result, control events and 21,588 "close car" chances (within `PASS_GAP_S` at the line, neither car pitting). `corpus.pkl` is local and git-ignored. Never load a pickle from elsewhere.

Unlabelled tyre compounds are skipped. Before that fix, Mexico City 2026 was silently dropped.

## Learned parameters (`ml/forecast/learn.py`)

- **Passing:** logistic regression on pace advantage with a shrunk intercept per circuit. It gives the advantage for a 50% pass chance: about 0.9 s a lap at Monza and 2.0 s at Monaco, where 9 of 1,383 chances succeeded.
- **Safety car, virtual safety car, red flag, retirement and penalty rates:** circuit history plus four races' worth of the overall rate.
- **Tyres:** pace and wear per compound, weighted towards the circuit. The 10th to 90th percentile between races is the stated range.

| Walk-forward check | Learned | Reference |
|---|---|---|
| Passing Brier, 65 races | 0.0737 | 0.0992 constant rate (95% interval of change -0.031 to -0.020) |
| Tyre wear error, 163 cases, s/lap² | 0.0111 | 0.0140 generic values |
| Wear inside the stated range | 71% | 80% target, so the ranges are too narrow |

Tyre age and DRS are not inputs to the pass model used in simulation. The existing Overtakes lab has them, but the simulator does not track DRS. Tyre age acts through pace.

## Pre-race forecast (`ml/forecast/forecast.py`, page `/forecast`)

Ridge regression predicts race pace from qualifying gap, grid, driver form, team form and last race. Its error spread becomes per-race pace uncertainty in 1,000 simulated races. Tyre plans come from `strategy/planner.py`. Practice sessions are not used. Rain is not forecast.

Walk forward: each race sees only earlier races and its own qualifying and grid. The first 20 races warm up. The last five (Mexico City to Yas Marina 2026) were reserved before any scoring. The reserved result was first computed after the forecast model was final. Later reruns recomputed the same forecast code after changes to live odds only.

Brier score, lower is better. Baseline: how often each grid slot led to the result in earlier races.

| | Forecast | Grid only | 95% interval of change |
|---|---|---|---|
| Win, 66 races | 0.0295 | 0.0302 | -0.0029 to 0.0017 |
| Podium | 0.0632 | 0.0649 | -0.0051 to 0.0019 |
| Top 10 | 0.1378 | 0.1478 | -0.0178 to -0.0020 |
| Mean finishing-place error | 2.88 | 2.97 | |
| **Reserved five:** win | 0.0362 | 0.0372 | -0.0051 to 0.0026 |
| Podium | 0.0854 | 0.0856 | -0.0038 to 0.0034 |
| Top 10 | 0.1183 | 0.1592 | -0.0985 to 0.0026 |
| Mean finishing-place error | 2.92 | 3.69 | |

Conclusion: clearly better than the grid for top-10 finishes only. No proven gain for wins or podiums. Podium percentages are well calibrated. Top-10 chances near zero are too low (2% stated, about 7% happened).

## Live win odds (`strategy/race_state.py`, `ml/forecast/live.py`)

`situation` rebuilds the race from laps completed so far, fits pace with the pre-race forecast as prior, and simulates the rest. A test changes later laps and checks the odds are identical. Baseline: how often a car in that position at that stage got the result.

| Win odds after | Model Brier | Position only | 95% interval of change |
|---|---|---|---|
| 25% of the race | 0.0272 | 0.0306 | -0.0077 to 0.0013 |
| 50% | 0.0193 | 0.0301 | -0.0176 to -0.0046 |
| 75% | 0.0160 | 0.0223 | -0.0145 to 0.0016 |

Bug fixed: a car in the pits was credited with new tyres before paying for the stop, so Norris jumped to 94% at Monza lap 46. `situation` now charges the rest of the stop. Total race distance is taken as known, which is hindsight for a shortened race such as Sao Paulo 2024. Monaco 2023 has five earlier races, too few to learn from, so it uses assumed values.

## Beat the pit wall (`strategy/pit_wall.py`, `/pitwall/:slug`)

Questions are built around real stops, one per driver. About half are asked five laps early so "pit" is not always the team's answer. Questions carry no result. Options are simulated with shared luck. A score is 100 within simulation noise of the best option, then falls with expected value lost. Teams had data F1LAB does not have.

## Strategy finder (`strategy/finder.py`, on `/simulator`)

Tries the best plan per starting tyre and stop count, plus shifts of three and six laps, against the full grid. Only the chosen driver changes plan.

## Ghost car (`apps/web/src/lib/duel.ts`, `/ghost/:slug`)

Official lap times pin both ends and fused motion fills in between. Laps are offered only when the motion is within 40 m of the line at both official times: 954 of 955 at Monza, 1,461 of 1,493 at Monaco, 1,095 of 1,115 at Sao Paulo. Treat gaps under 0.1 s as level. Bend numbers are not official.

Bug fixed: Albon's Monza speed feed froze for about ten minutes, which left the car laps behind and then too fast in every view. `repair_speed` uses position speed where the feed disagrees for ten seconds.

## Race story (`session/story.py`)

Finds lead changes, undercuts, long fights, cautions, the biggest climb, the fastest lap and the finish. Each moment carries `known_seconds`, so spoiler mode hides it until its outcome has happened. Red-flag stops never count as undercuts. Positions are read at the timing line.

## Reproduce

```bash
.venv/bin/python -m f1_racelab.ml.forecast.fetch      # about 20 minutes the first time
.venv/bin/python -m f1_racelab.ml.forecast.corpus
.venv/bin/python -m f1_racelab.ml.forecast.live
.venv/bin/python -m f1_racelab.ml.forecast.forecast --final
```
