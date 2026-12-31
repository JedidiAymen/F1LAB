# Historical radio coverage audit

Since 2026-12-31 the published clips can be played directly from Formula 1's server with an opt-in flag. See [architecture](TEAM_RADIO_ARCHITECTURE.md#direct-playback-of-the-published-clips). The audit below describes the default.

On 2026-11-30 the local research build queried OpenF1's `team_radio` endpoint once per race session key, with no driver or time filter. The resulting snapshots contain 288 unique markers. Each returned recording reference matched the official static media host and path pattern. The audit counted zero duplicate rows, zero rejected rows and zero missing references. Media reachability, duration and spoken content were untested. The browser receives zero playable URLs from these three manifests.

| Race | Key | Published and retained | Drivers | Before replay | In replay | After replay | Important |
|---|---:|---:|---:|---:|---:|---:|---:|
| Monza 2025 | 9912 | 32 | 11 | 2 | 28 | 2 | 1 |
| Monaco 2023 | 9094 | 195 | 20 | 14 | 168 | 13 | 7 |
| São Paulo 2024 | 9636 | 61 | 18 | 16 | 32 | 13 | 4 |

Replay windows end at 5014.715, 7030.073 and 8935.817 seconds respectively. The endpoints are inclusive. “Important” counts contextual scores of at least 60. Aggregate coverage describes the returned JSON selections. The total number of team communications is unknown.

| Race | Exact provider response SHA-256 |
|---|---|
| Monza | bda42c2496a117bbeb40eff288b3d4d9dce969e6185082b3987dcc56db51dc90 |
| Monaco | 8b3bfb1c961d4714264ad6ba48b87eb2acc54be91646b6a723ef0027386ed2c6 |
| São Paulo | 96a257f0a8bd635a2366f800339f0a4233eb712a31f114e82438e6d721e089f0 |

## Distribution across published channels

| Race | Published rows by driver |
| --- | --- |
| Monza 2025 | PIA 7, VER 6, NOR 5, HAM 3, LEC 3, SAI 3, ALO 1, BEA 1, HUL 1, OCO 1, TSU 1 |
| Monaco 2023 | SAI 26, RUS 22, VER 15, ALO 13, HAM 11, HUL 11, OCO 11, PER 11, BOT 9, NOR 9, ZHO 9, DEV 7, MAG 7, GAS 6, SAR 6, STR 6, ALB 5, TSU 5, LEC 3, PIA 3 |
| São Paulo 2024 | NOR 15, VER 7, COL 4, HAM 4, RUS 4, ALO 3, BEA 3, LAW 3, TSU 3, BOT 2, HUL 2, LEC 2, OCO 2, PER 2, PIA 2, GAS 1, SAI 1, ZHO 1 |

Driver counts are scoped to the published race-session index. Practice, qualifying and other weekends are outside the verified replay catalogue.

## Provider and permission findings

- OpenF1 documents free historical access from 2023, a limited published radio selection, and substantially reduced 2026 availability. Its published fields include driver number, meeting, session, UTC date and recording reference. A free metadata query provides no express licence to embed the referenced audio in this app. [OpenF1 API documentation](https://openf1.org/docs/#team-radio)
- Formula 1's public guidelines identify rights in audio, describe authorized forms of sharing official social content and restrict copying, app use and AI use. An official timing-host MP3 is a media file, with no accompanying official social embed in these records. The local adapter stores only metadata, exposes no media link and performs no speech processing. Substantial data redistribution and deployment rights require separate review. [Formula 1 public guidelines](https://www.formula1.com/en/information/guidelines.4EOKE9RRqevL4niTK9kWyt)
- FastF1's private timing endpoint map identifies TeamRadio as a stream of links. Its documented high-level data reference includes timing, status, race control and telemetry. We found no additional independent coverage or media permission in those interfaces. The implementation uses the public OpenF1 JSON index and the same existing replay pack for driver and context fields. [FastF1 endpoint map](https://github.com/theOehrly/Fast-F1/blob/main/fastf1/_api.py) · [FastF1 data reference](https://github.com/theOehrly/Fast-F1/blob/main/docs/data_reference/index.rst)

The full raw indices and generated per-event manifests remain under ignored data directories. Reproduction commands and failure handling are in [the architecture notes](TEAM_RADIO_ARCHITECTURE.md). The fetch required network access for DNS resolution. Once cached, all three rebuilt offline.
