# Estimated radio importance

For each published radio marker, the builder searches canonical replay observations in the preceding 45 seconds, including the marker time. Driver-specific cues must match the marker's driver. Global track and weather cues apply to all cars. A dry or wet first weather reading establishes a baseline. The first known position for a driver also establishes a baseline.

| Observed replay cue | Weight |
|---|---:|
| Track status observation | 95 |
| Same driver's pit stop | 90 |
| Change in measured rainfall indicator | 80 |
| Change in the driver's observed running position | 66 |

For each eligible cue, score equals weight minus the integer part of its age in seconds divided by three. The highest score wins, with later observation time and then stable event ID breaking ties. An empty window yields score 0 and category “unclassified.” The response includes the elapsed seconds, category and related event ID/time. Important mode selects scores of 60 or greater.

A correlation describes when a marker appeared relative to public timing observations. Driver radio and timing can have different reporting delays. A position change may come from a pit stop, retirement or on-track pass. A marker near rain might concern something else entirely. The rank is an uncalibrated browsing heuristic with no human relevance labels, model training, audio analysis, speaker recognition, inferred speech, sentiment or transcript. Twelve of 288 published markers met the threshold across the three real builds. The remaining markers remain accessible in the complete index.

Tests use invented markers to verify causal cutoff, per-driver isolation, expiry, rainfall transitions, missing context and ordering. [Coverage audit](TEAM_RADIO_DATA_COVERAGE.md) · [Reproduction and API](TEAM_RADIO_ARCHITECTURE.md)

The browser offers contextual threshold settings of 60, 75 and 90. A setting changes the Important view, marker treatment and Important autoplay eligibility. Source scores and categories are retained. Per-message editorial overrides and transcript-derived categories remain future work pending a permitted review corpus.
