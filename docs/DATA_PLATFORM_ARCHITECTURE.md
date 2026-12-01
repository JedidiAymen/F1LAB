# APEX historical data platform

The local coverage inventory validates the three catalogued OpenF1 races. It writes a queryable Parquet table with one row per race and artifact, and prints the same rows as JSON. It runs without provider access and does not change the replay API or canonical session clock.

| Layer | Current artifact | Use |
|---|---|---|
| Bronze | Exact cached OpenF1 JSON below `data/raw/openf1/` | Offline rebuild of replay, radio and telemetry artifacts |
| Silver | Gzip replay packs in `data/processed/replay_packs/`, radio manifests in `data/processed/team_radio/`, eligible telemetry laps in `data/processed/telemetry_laps/` | Local API serves the existing canonical replay and analysis contracts |
| Gold | Operator-selected replay coverage Parquet output | Audit availability, provenance of local files and unavailable coverage independently |

Provider lineage remains in the Silver manifests and pack provenance. The coverage table records the SHA-256 of each inspected replay pack, radio manifest or telemetry manifest. These digests fingerprint the local inputs. The inspector also verifies each listed telemetry file against the digest inside its manifest. The table uses PyArrow with a versioned schema, integer counts, seconds in 64-bit floats, and nullable metrics for unknown or inapplicable values. It stores neither raw provider payloads nor recording references. Input data stays outside Git.

## Run locally

```sh
.venv/bin/python -Bm f1_racelab.data.replay_inventory \
  --output data/processed/replay_coverage/inventory.parquet
.venv/bin/python -B -c 'import pyarrow.parquet as pq; print(pq.read_table("data/processed/replay_coverage/inventory.parquet", columns=["slug", "artifact", "status"]).to_pandas().to_string(index=False))'
.venv/bin/pytest -q tests/test_replay_inventory.py
```

The command can inspect a different processed tree via `--processed-root` and select races with a repeated `--session` option. Omitting `--output` prints JSON only. An invalid artifact or a missing replay yields exit 1 and still reports every inspected row. A missing optional artifact remains visible and allows the replay check to pass. Output replacement is atomic.

## Validation

- Replay reuses `ReplaySource` for the schema, event reducer and timestamp checks. The inventory also checks the catalogued session and clock origin, requires timed events and a unique roster, validates event identity, and seeks to the end. Failing the replay check leaves the in-window radio split unknown.
- Radio uses the existing metadata schema, validates the session and clock, checks the event counts against the provider index audit and verifies the signed session time against each UTC timestamp. Its available state is reported as `metadata_only`. Records before zero or after the replay end are counted separately. The end is inclusive.
- Telemetry validates the catalogue and every retained lap with the same loader as the API. That loader checks the file path, checksum, compressed payload, session and lap identity, manifest consistency and eligibility. A corrupt retained lap makes the library invalid as a whole.

## Local evidence

| Session | Replay duration (s) | Drivers | Discrete events | Location samples | Verified telemetry laps | Radio before / in / after |
|---|---:|---:|---:|---:|---:|---|
| Monza 2025 | 5,014.715 | 20 | 1,592 | 198,300 | 45 | 2 / 28 / 2 |
| Monaco 2023 | 7,030.073 | 20 | 2,220 | 280,028 | 122 | 14 / 168 / 13 |
| São Paulo 2024 | 8,935.817 | 20 | 1,842 | 321,094 | 91 | 16 / 32 / 13 |

Real-data audit at source SHA `b3166dc514133140b5c98440d215c8e8f110c57e` used Python 3.12 and PyArrow 25.0.1. The 258 retained telemetry laps cover two drivers per race. Monaco's local source evidence records the pit endpoint unavailable. São Paulo's driver 23 has no valid location samples. The 288 radio markers have zero playable recordings. Tests use synthetic inputs to exercise missing and corrupt artifacts, a wrong session, mismatched clock and Parquet null semantics.

These are checks over local snapshots. The inventory does not revalidate remote availability, measure total team communications or establish rights to distribute underlying data. Radio context attribution is not yet bound to a historical replay build by the radio manifest. The same local report could inform future archive readiness, with explicit refresh policy and a validation cache if used in the serving path. [OpenF1 source](https://openf1.org/docs/) · [Radio coverage and permissions](TEAM_RADIO_DATA_COVERAGE.md) · [APEX review](APEX_REVIEW.md)

## Offline discovery and backfill planning

The Bronze cache inventory reads every JSON snapshot under `data/raw/openf1/sessions/`. It validates the temporal identity, deduplicates repeated metadata by provider session key, and reports conflicts without selecting between them. It retains practice, testing, sprint and cancelled sessions. Season totals describe the local snapshots, which can include scheduled sessions and do not establish provider coverage beyond those snapshots.

```sh
.venv/bin/python -Bm f1_racelab.data.openf1_cache_inventory \
  --through 2026-12-01T00:00:00Z > /tmp/f1lab-openf1-cache-inventory.json
.venv/bin/python -Bm f1_racelab.data.openf1_cache_inventory \
  --session-key 9094 --resource pit --resource team_radio \
  --through 2026-12-01T00:00:00Z --limit 5
.venv/bin/pytest -q tests/test_openf1_cache_inventory.py tests/test_openf1_offline.py
```

The inspector and cache client share the same exact-query addressing. The resource identity includes the endpoint and sorted parameters, and its cache file stem is the first 20 hex characters of the SHA-256 of that identity. Exact session metadata and driver rosters receive content and identity checks. Other files use a bounded nonempty-file check and appear as `present_unchecked`. This avoids parsing roughly 1.4 GB of high-frequency caches in a coverage report. A validated roster provides parameters for driver-specific location and car data. Per-driver resource coverage remains null when the roster is unknown. The race core indicator includes the exact session, roster, replay resource and location requests. A prior same-session historical 404 documented by the existing replay manifest can satisfy optional pit or weather coverage. Only the Silver/Gold validation validates served artifacts.

The backfill plan emits at most 25 rows by default, ordered by newest elapsed race first and deterministic resource/driver order within each race. A timezone-aware `--through` argument is required to enable planning. Cancelled races, practice, qualifying, and sprints remain discoverable and do not generate requests for the race replay builder. Use repeated `--season`, `--session-key` and `--resource` filters and a lower `--limit` to plan a smaller batch. The report includes exact endpoint, parameters, cache path and reason status. It cannot count per-driver requests for races with unknown rosters. The plan performs no HTTP requests, does not change any cache file and does not imply provider availability, media rights or a built replay.

Real local run at the stated cutoff inspected 12 session metadata snapshots. All 495 unique session records were accepted and no conflicts or malformed rows were reported. Provider session type groups sprint and Grand Prix under Race, and groups sprint qualifying and Grand Prix qualifying under Qualifying. Each year's JSON section also breaks down exact session names and each resource status.

| Season | Sessions | Practice type | Qualifying type | Race type | GP / Sprint | GP qualifying / Sprint qualifying | Testing days | Cancelled | Elapsed GP eligible for planning | Core cache race candidates |
|---|---:|---:|---:|---:|---|---|---:|---:|---:|---:|
| 2023 | 118 | 60 | 29 | 29 | 23 / 6 | 23 / 6 | 3 | 5 | 22 | 1 |
| 2024 | 123 | 63 | 30 | 30 | 24 / 6 | 24 / 6 | 3 | 0 | 24 | 1 |
| 2025 | 123 | 63 | 30 | 30 | 24 / 6 | 24 / 6 | 3 | 0 | 24 | 1 |
| 2026 | 131 | 69 | 31 | 31 | 25 / 6 | 25 / 6 | 6 | 10 | 22 | 0 |

The full report identified 532 missing or invalid requests with known parameters across 92 elapsed Grand Prix sessions. Of those sessions, 86 lack a validated cached race roster. The plan emitted 25 requests and began with the exact session metadata query for cached session key 11428. The filtered Monaco plan emitted zero requests because radio metadata is cached and the prior pit 404 is documented. The 2023–2025 core candidates are the three already validated APEX races. Eight focused tests passed, covering synthetic collision, corruption, cancellation, cutoff, resource selection, roster fan-out and known-absence cases as well as the existing offline adapter contract.

## Phase II backfill and analytics readback

The independent audit table above records the starting lap library. Rebuilding from local raw car data using `.venv/bin/python -m f1_racelab.telemetry.lap_library --all --offline` and rerunning the inventory validated 370, 1,165 and 697 laps respectively, across 57 of the 60 driver-session roster entries. Also run `.venv/bin/python -m f1_racelab.session.classification` to generate 20 validated result rows for each race from the exact cached `session_result` request. The API reads the processed artifact from `data/processed/race_classification/`. It verifies session and meeting keys, preserves unclassified outcomes, and cannot initiate provider fetches.

A read-only DuckDB 2.0.1 process opened the nine-row Gold Parquet artifact from the Phase II rebuild and returned 3 valid replay rows, 3 metadata-only radio rows, and 3 valid telemetry rows summing to 2,232 laps. It used an isolated `uv pip install --target /tmp/f1lab-phase-ii-duckdb 'duckdb>=2.0.0'` and `PYTHONPATH=/tmp/f1lab-phase-ii-duckdb`, leaving the locked regression environment intact. Against `data/processed/apex-phase-ii/replay-inventory.parquet`, the query was:

```sql
SELECT artifact, status, count(*) AS races, sum(telemetry_laps) AS laps
FROM read_parquet('data/processed/apex-phase-ii/replay-inventory.parquet')
GROUP BY ALL
ORDER BY artifact;
```

This verifies local DuckDB interoperability. Scheduled jobs, durable ingestion tracking, a remote storage adapter, and an isolated Kafka streaming experiment remain open.
