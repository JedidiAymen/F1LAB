# Motion pipeline and race simulator

## Fused replay motion

`python -m f1_racelab.session.motion --session all` writes `data/processed/replay_motion/<slug>.motion.gz` (ignored by git). The replay falls back to provider samples on the 2D map when this file is missing.

- **Input:** OpenF1 location (decimetres, irregular, about 4 Hz) and car speed (km/h). Real provider data for three races.
- **Line:** a closed 3D reference line refined from clean laps, including provider elevation. The timing line comes from lap completions.
- **Distance:** speed is integrated for smooth motion, and the smoothed difference from projected position removes drift. `limit_steps` spreads provider position jumps over time: a car never reverses and gains at most 12% + 2.5 m/s over its measured speed.
- **Output:** 4 Hz, centimetre integers. The browser uses monotone cubic interpolation, so 2D and 3D read one clock at every frame.

| Race | Line length (official) | Elevation range | Timing-line error, median / p90 | Laps |
|---|---|---|---|---|
| Monza 2025 | 5764.5 m (5793) | 12.4 m | 4.06 / 11.31 m | 974 |
| Monaco 2023 | 3265.1 m (3337) | 41.2 m | 2.04 / 7.18 m | 1513 |
| Sao Paulo 2024 | 4230.7 m (4309) | 42.1 m | 4.21 / 12.42 m | 1132 |

The racing line is shorter than the official centre line. Lateral position is noisy at the scale of a car width, so side-by-side placement is estimated. Numbers beside bends on the 2D map are guides, not official turn numbers. Road width, barriers, buildings and trees are illustrative. Cars are original procedural models with team colours and numbers, without logos or sponsors.

## Full-grid race simulator

`strategy/race_engine.py`, served by `/api/v1/simulator/{slug}` (`GET`, `POST /run`, `POST /motion`) and shown at `/simulator/:slug`.

`lap = condition[lap] + driver + compound + wear * tyre_age + dirty_air * following` (seconds). `condition` is the field's recorded pace per lap. Coefficients are a ridge fit with Huber weights on green-flag laps, pulled towards the circuit priors. Pit loss is the median measured in-lap plus out-lap loss, or the prior when fewer than five stops are usable.

Rates and passing difficulty are learned from earlier races when `data/processed/forecast/knowledge` has been built. See [race intelligence](RACE_INTELLIGENCE.md). Virtual safety cars slow the field without closing it up. Red flags close the field and give a free tyre change. Time penalties are added at the finish.

Each world draws lap noise, daily form, launch, pit-stop error, retirements and safety cars from separate seeded streams. The same seed therefore gives the same luck before and after a strategy change. A faster car passes with a logistic probability of its pace advantage, or is held 0.7 s behind. Under a safety car the field closes up, stops cost 55% of normal, and every car takes its next stop early if it is due within half a race distance.

`race_motion.py` stretches the fastest recorded lap shape to each simulated lap time, so the featured race plays in the same 2D and 3D views. It is labelled simulated throughout.

### Evidence

Relative pace on later laps, fitted on the first 60% of the race (mean absolute error, seconds):

| Race | Model | Driver pace only | No model | Held-out laps |
|---|---|---|---|---|
| Monza 2025 | 0.298 | 0.359 | 0.477 | 351 |
| Monaco 2023 | 0.823 | 0.872 | 0.949 | 166 |
| Sao Paulo 2024 | 0.364 | 0.390 | 0.591 | 390 |

Measured on the final code. The driver ridge strength was lowered from 4 to 1 after a synthetic recovery test showed too much shrinkage.

Finishing order against the real classification, 400 worlds. **In-sample**: pace comes from the same race, so this checks the race logic and is not forecast skill.

| Race | Simulator mean position error | Grid order error | Rank correlation, simulator / grid |
|---|---|---|---|
| Monza 2025 | 2.65 | 3.05 | 0.74 / 0.70 |
| Monaco 2023 | 2.10 | 2.10 | 0.88 / 0.87 |
| Sao Paulo 2024 | 4.20 | 4.60 | 0.60 / 0.48 |

The early-stop window under a safety car was widened from 12 laps to half a race after leaders were seen ignoring a cheap stop. The agreement figures were recomputed after that change.

### Limits

These figures include learned rates, red flags, penalties and pace uncertainty. They are slightly weaker than the first version (2.45, 2.00 and 3.80), which had fewer sources of luck.

- What-if odds use pace from the same race and are not forecasts.
- Without learned data, passing difficulty and event rates fall back to `ASSUMPTIONS`.
- Sao Paulo has too few usable stops, so its pit loss is assumed.
- Compounds with under 25 clean laps are marked assumed.
- Damage and team orders are not modelled.
- The simulator does not enforce the two-compound rule. Strategy Lab does.
