# Sporting regulations for tyre plans

The strategy optimizer checks a proposed completed race before timing and ranking its candidates. The default `regulated` search admits only plans that satisfy the implemented rules and have sufficient verified race-start inventory. The `hypothetical` search, explicit Compare and Monte Carlo can time unrestricted scenarios. They show whether each plan is compliant, invalid, or uncertain and rank by modeled time.

| Event | Version | Dry-weather race nominations | Additional checks |
| --- | --- | --- | --- |
| 2025 Monza | 2025.5-monza.1 | C3 Hard, C4 Medium | Car #1 race-start evidence confirms two Hard sets and at least one Medium set. |
| 2023 Monaco | 2023.5-monaco.1 | C3 Hard, C4 Medium | No Monaco-specific three-set rule. |
| 2024 São Paulo | 2024.7-brazil.1 | C3 Hard, C4 Medium | The simulator uses a dry scenario by default, including for this historically wet race. |
| 2025 Monaco | 2025.5-monaco.1 | C4 Hard, C5 Medium | At least three distinct physical tyre sets, including in wet scenarios. Rules assessment only. The replay and timing model are for 2023. |

For a completed dry race, the plan must use two distinct slick specifications, at least one nominated for the race. Actual Intermediate or Wet use in a permitted scenario removes this slick requirement. A wet weather declaration by itself does not remove it. An optional heavy-rain safety-car interval requires full Wets through its specified lap. Stops fit a different set after the numbered lap. Duplicate stops on a lap, or a stop on or after the finish lap, cannot be timed by the simulator. Weather transitions and suspension penalties require additional scenario modeling.

Assessment counts the opening set plus one set per stop. A trusted caller may pass known per-compound counts. Missing counts remain uncertain. For Monza #1, Pirelli's qualifying report confirms both Hard sets remained and the actual grid start confirms at least one Medium. The count of other compounds and unverified extra Medium sets stay unknown. Weekend allocation alone gives no driver-specific race-start count. This assessment covers the documented tyre checks, including availability under the distinct-set assumption. It excludes pressure, wear, technical directives outside the registered events, red-flag set changes, and sanctions. Weather is a simulation input. Neither rain nor a stint prediction authorizes an actual pit call.

- [2023 FIA Issue 5, Article 30.5(n–o)](https://www.fia.com/sites/default/files/fia_2023_formula_1_sporting_regulations_-_issue_5_-_2023-04-25_0.pdf#page=36) and [2023 Monaco event notes V2](https://www.fia.com/sites/default/files/decision-document/2023%20Monaco%20Grand%20Prix%20-%20Event%20Notes%20-%20Pirelli%20Preview%20V2.pdf).
- [2024 FIA Issue 7, Article 30.5(m–n)](https://api.fia.com/sites/default/files/fia_2024_formula_1_sporting_regulations_-_issue_7_-_2024-07-31.pdf#page=37) and [2024 São Paulo event notes](https://www.fia.com/sites/default/files/decision-document/2024%20S%C3%A3o%20Paulo%20Grand%20Prix%20-%20Event%20Notes%20-%20Pirelli%20Preview.pdf#page=2).
- [2025 FIA Issue 5, Article 30.5(m–n)](https://www.fia.com/system/files/documents/fia_2025_formula_1_sporting_regulations_-_issue_5_-_2025-04-30.pdf#page=37), [2025 Monza event notes V2](https://www.fia.com/system/files/decision-document/2025_italian_grand_prix_-_event_notes_-_pirelli_preview_0.pdf#page=2), [2025 Monaco event notes](https://www.fia.com/system/files/decision-document/2025_monaco_grand_prix_-_event_notes_-_pirelli_preview.pdf#page=2), and [Pirelli post-qualifying inventory](https://press.pirelli.com/verstappen-ready-to-chase-the-chimera-from-pole/), and [Pirelli Monza race report](https://press.pirelli.com/verstappen-wins-a-monza-for-the-record-books/).

FIA and Pirelli retain rights in their source documents. The code encodes the documented checks independently and links to the original publications.

## Reproduce

```bash
.venv/bin/pytest -q tests/test_sporting_regulations.py tests/test_strategy_simulator.py
curl -sS 'http://127.0.0.1:8012/api/v1/strategy/monza-2025/best?max_stops=0'
curl -sS 'http://127.0.0.1:8012/api/v1/strategy/monza-2025/best?max_stops=0&mode=hypothetical'
```

The first API request returns an empty ranking. The second returns single-compound timing hypotheses with invalid tyre assessments. The default Monza selection of Hard and Medium with one allowed stop returns verified tyre plans for car #1. The search uses a shared pit-lap grid with ten-lap minimum stints and supports at most two stops. Compare can simulate shorter stints and extra stops.
