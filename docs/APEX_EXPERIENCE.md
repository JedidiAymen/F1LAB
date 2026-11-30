# F1LAB APEX

APEX is a Formula 1 replay archive and engineering workstation. It starts at `/`, with race stories at `/race/:slug`, the spectator player at `/race/:slug/watch`, and Race Control, Radio Center, Strategy and Research at `/race-control`.

## Design decisions

- The archive uses one unbranded editorial cover and a separate provider-derived circuit silhouette. The cover is an original generated illustration. It does not depict Monza or any actual driver or race.
- Asphalt and carbon form the background and surfaces. Racing red identifies interaction and navigation. Track green remains reserved for semantic signals such as track status. Driver, tyre and flag colors retain their own meaning.
- Barlow Condensed gives the brand and headings a recognizable rhythm. Geist and Geist Mono support interface text and aligned timing. Space and color tokens are in `apps/web/src/Apex.css`, and durations are in `apps/web/src/lib/apex-motion.ts`.
- The fan player defaults to circuit and race context. Engineer mode offers the driver tower, detailed inspector and further analysis over the same mounted replay. The archive exposes pack availability and offers resuming from a bookmark stored in the current browser.
- The timing tower displays observations in canonical order. Sequential playback snapshots can show a rank change. The comparison is discarded across seeks, backward steps and missing values. The 2D map can zoom, pan and toggle the focused driver trail. The optional 3D view is loaded on demand and falls back to 2D on context failure.
- Mobile puts the circuit first, offers Timing and Race Control switches, and keeps transport fixed. Map dragging is enabled once zoomed. J and L seek 10 seconds, and K or Space toggles playback when focus is outside interactive controls.
- Strategy and Research load on demand. Evidence, dataset descriptions, uncertainty, baselines and adverse results remain tied to existing API outputs. Strategy remains a counterfactual using the same deterministic backend.

## Visual references and assets

| Reference | Design principle |
| --- | --- |
| [F1 broadcast production](https://www.formula1.com/en/latest/article/insight-how-f1-tvs-ever-evolving-presenter-pundit-and-production-team-take.73cTy4IgiS71O2k8Fkibir.html) and [F1 TV](https://www.formula1.com/en/page/what-is-f1-tv-pro) | A primary picture, readable race context and optional secondary channels |
| [MultiViewer race trace](https://multiviewer.dev/docs/usage/race-trace) | Let viewers jump between moments, data and the main race |
| [McLaren Applied ATLAS](https://docs.atlas.mclarenapplied.com/introduction/course/first-hour/) and [MoTeC i2](https://www.motec.com.au/products/I2) | Aligned measurements, distance-based comparison, persistent units and scope |
| [EA Sports F1 accessibility](https://www.ea.com/able/resources/f1-25) and [Forza Motorsport spectator mode](https://forza.net/news/forza-motorsport-update-12) | Keep transport easy to reach and give the circuit enough space |
| [M-Sport Raptor design case study](https://www.ryzeagency.co.uk/news/ryze-wins-site-of-the-day-at-awwwards-for-m-sport-raptor-website/) and [Lando Norris design case study](https://www.omgrowth.ai/our-work/lando-norris/) | Concentrate photography and expressive typography in the editorial entry |
| [SiteInspire automotive archive](https://www.siteinspire.com/websites/category/automotive) | Keep the archive editorial and leave the dense timing presentation for playback |
| [Motion layout examples](https://motion.dev/docs/react-layout-animations) | Use position transitions to communicate state changes and respect reduced motion |

`apps/web/public/apex-cover.webp` is original generated artwork commissioned for the archive. No logos, driver portraits or broadcast assets are bundled. [Barlow Condensed](https://github.com/google/fonts/tree/main/ofl/barlowcondensed) and [Geist and Geist Mono](https://github.com/vercel/geist-font) use the SIL Open Font License 1.1. Icons use the existing Lucide dependency under the [ISC license](https://github.com/lucide-icons/lucide/blob/main/LICENSE). The build carries the notices under `apps/web/public/licenses/`. Circuit and timing provenance comes from the existing local replay packs. Team radio has its own [coverage and permissions](TEAM_RADIO_DATA_COVERAGE.md).

## Reproduction

From the repository root, start `.venv/bin/uvicorn f1_racelab.api:app --host 127.0.0.1 --port 8030`. In `apps/web`, run `F1LAB_API_URL=http://127.0.0.1:8030 npm run dev -- --host 127.0.0.1 --port 5199`. See the [review](APEX_REVIEW.md) for checks and evidence. Historical playback depends on local replay packs.

## Source map

| Area | Changed paths |
| --- | --- |
| Discovery and handoff | `components/RaceStory.tsx`, `components/ApexBrand.tsx`, `lib/apex-replay.ts`, `public/apex-cover.webp` |
| Navigation and design | `App.tsx`, `App.css`, `Apex.css`, `ApexAnalysis.css`, `lib/apex-motion.ts` |
| Replay, timing and circuit | `components/ReplayWorkspace.tsx`, `components/TrackMap.tsx`, `components/Circuit3D.tsx`, `lib/circuit-geometry.ts` |
| Telemetry and strategy | `TelemetryPanel.tsx`, `StrategyLab.tsx`, `WhatIfLab.tsx`, `ReplayStrategyFork.tsx` under `components` |
| Research | `PredictionLab.tsx`, `ForecastPanel.tsx`, `RacePaceLab.tsx`, `DriverDnaLab.tsx`, `OvertakeLab.tsx`, `ResearchObservatory.tsx`, `AgentInvestigation.tsx`, `PairedAgentStudy.tsx` under `components` |
| Radio | `components/radio/`, `src/f1_racelab/session/team_radio.py`, read-only route in `src/f1_racelab/api.py` |

Frontend paths are relative to `apps/web/src` except the cover, which lives in `apps/web/public`. The analysis patches update presentation and how controls select existing results. Telemetry zoom uses equal endpoints on both traces and the delta. Local cursor selection only updates replay when the user seeks. Strategy plots use saved or simulated lap times as labeled and retain the deterministic simulation, Monte Carlo seed and research evidence. Unsupported media, story, telemetry and analytics data remain visibly unavailable.
