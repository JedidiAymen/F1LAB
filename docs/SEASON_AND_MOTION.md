# Season hub, race reports, games and motion design

Measured 2026-12-31 on real OpenF1 data.

## What was borrowed, and from where

Ideas only. No code, assets or layouts were copied.

| Idea | Seen at | Here |
|---|---|---|
| Results and people first, clear navigation | [Formula 1 relaunch article](https://www.formula1.com/en/latest/article/formula-1-launches-new-website-and-personalised-mobile-app.1knZbPSCZ2tS2z6ADRn2Gs) | Home page opens on the latest podium and title fight |
| A chart that tells the match as it runs | [Sofascore Attack Momentum](https://www.sofascore.com/news/how-sofascores-attack-momentum-changed-sport-analysis) | Lap chart and title race that play |
| One rating per player | [Sofascore rating](https://www.sofascore.com/news/sofascore-rating) | Driver ratings, with every part shown |
| Mini sectors and stint charts | [f1-dash](https://github.com/Slowlydev/f1-dash) | Ghost car section map, tyre bars |

The search results were summaries. The sites themselves were not tested.

## Data (`session/season.py`)

`python -m f1_racelab.session.season` turns cached sessions into `data/processed/season/` (ignored by git): an index, one file per season and one per race. 93 races, 2023 to 2026, build in about a second. `ml/forecast/fetch.py` now also fetches sprint results.

- **Lap chart:** order of line crossings each lap. The next lap's start is used when a lap has no time.
- **Pace:** median gap to the field's median on the same lap, in percent. In-laps, out-laps, lap 1 and laps 7% off the pace are left out. At least 8 laps are needed.
- **Rating:** 6 plus capped parts for result, places gained, pace, pace against the teammate and consistency. It is F1LAB's own formula, has not been validated against any other rating, and cannot see car damage or team orders.
- **Filled points:** OpenF1 has no points for some finishers at Jeddah and Austin 2023. They are filled from the finishing place, with the fastest-lap point used until 2024. The page says so.

Check against official totals: 2023 Verstappen 575 and Perez 285, 2024 Verstappen 437 and Norris 374, 2025 Norris 423, Verstappen 421 and Piastri 410. All match. The official figures were known values, not fetched. 2026 totals were not checked against a second source.

## Pages

- `/season/:year` title race for drivers or teams, five points systems, calendar and table.
- `/results/:key` podium, lap chart and tyres on one playhead, ratings, full result.
- `/predict` podium game against the walk-forward forecast. `/lights` reaction test. `/play` lists all games.
- `/ghost/:slug` has a 25-section map of who was quicker. Under 5 ms counts as level.
- `SiteNav.tsx` is the one header, the Ctrl K search, the phone bar and the page wipe.

## Motion rules

- Motion shows change: cars swapping places, points growing, a podium being filled. Everything that plays can be paused and scrubbed.
- `lib/playhead.ts` drives season and race playback. It starts when scrolled into view and never jumps after a hidden tab.
- With reduced motion, playback sits at the end, wipes and lights are off, and content is not moved.
- Spoiler mode hides results on the home, season and report pages until asked.

## Limits

- Full 3D replays still exist for three races only.
- The grid shown is the qualifying grid OpenF1 publishes, so late penalties may be missing.
- Reaction times include screen and input delay.
