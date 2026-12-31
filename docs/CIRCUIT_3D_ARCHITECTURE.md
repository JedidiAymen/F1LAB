# Replay 3D circuit

> **2026-12-31:** The scene was rebuilt at true metric scale on fused motion. The text below describes the earlier version. See [Motion pipeline and race simulator](MOTION_PIPELINE.md).

## Data and time

The lazy 3D scene uses the replay manifest's `CircuitGeometry` and the same committed driver states, driver selection and session seconds as the 2D circuit. `seekRevision` identifies the committed seek. A car snaps to the supplied position on a revision change, on pause, under reduced motion, and on clock discontinuities. During ordinary playback, the presentation smooths its position and yaw using `1 − exp(−20 Δt)`, with frame delta `Δt` in wall-clock seconds. This smoothing changes the display pose only. It has no effect on session time or recorded state. A paused canvas redraws on demand.

## Geometry and fidelity

`circuitModel` validates the provider's ordered XY driving-line points, removes duplicate adjacent knots and removes the duplicate end knot for a closed loop. It centers the bounds, scales the longer span to 10 scene units, and maps source Y to negative scene Z. A centripetal Catmull–Rom spline sampled at 384 equal arc-length intervals supplies the ribbon. Lateral offsets follow the local segment normal. A closed ribbon uses the same edge normal at both ends. The original track source remains the provider-derived driving line, including the lap origin used for the checkered marker when present.

`locate` applies the same XY transform to driver coordinates. The car keeps its lateral offset, including positions beside the ribbon. Only its heading is estimated from the closest spline segment. Close or overlapping branches can yield ambiguous heading, particularly off the driving line. Road width, bevel height, car dimensions and the ground grid use schematic display units. Source-car altitude, surveyed road width, kerb positions and pit-lane geometry are unavailable in this view. The lap origin may itself be estimated by the source adapter.

The footer distinguishes measured, estimated, unclassified and unavailable selected-driver positions. “Measured XY” means the canonical sample came from the position feed. Its precision is limited by that feed and the play-time display can be visually smoothed. The OpenF1 replay packs used here store approximate Cartesian coordinates in unknown provider units.

## Camera and rendering

Orbit provides an interactive overview and Top uses a fixed overhead camera. Follow uses an oblique camera translated with the selected car's rendered group and a closer orthographic zoom. The fixed offset keeps the display orientation stable through bends. With missing selected-driver coordinates, Follow is disabled and the scene displays Orbit until valid coordinates return or the viewer chooses another mode. The in-scene driver acronym and pale selection ring identify the selected car. The independent amber ring retains the playing-radio indicator.

The vehicle shapes are original procedural boxes merged into two shared geometries. The circuit uses local procedural materials, ribbons and checkers. No vehicle, circuit or broadcast assets were imported. The existing lazy boundary handles renderer initialization failures. A WebGL context-loss listener returns the workspace to 2D, preserving the replay state.

## Verification

Implementation base `b3166dc514133140b5c98440d215c8e8f110c57e` on `feat/apex-phase-ii`. Commands run from `apps/web`. Browser evidence uses the local cached OpenF1 Monza 2025 pack (session 9912, 20 drivers, 198,300 position samples reported by its manifest). The circuit input was derived from driver 30, lap 7, with 168 retained source points. [Local replay manifest](../data/processed/replay_packs/monza_2025_race.json.manifest.json) · [OpenF1 documentation](https://openf1.org/docs/)

- `npx eslint src/components/Circuit3D.tsx e2e/circuit-3d.spec.ts vite.config.ts` and `npx tsc -b` passed with Node v22.23.2.
- `F1LAB_E2E_WEB_PORT=5255 F1LAB_E2E_API_PORT=8055 npm run test:e2e -- circuit-3d.spec.ts fan-race.spec.ts --output=/tmp/f1lab-circuit-final` passed six Chromium tests. The Follow regression checks the projected driver's badge near the viewport center, NOR-to-PIA selection at an unchanged replay time, and a forward seek from 4055.629 s to 4065.629 s with Follow still active. Fan replay covers Orbit and Top, reduced-motion mobile, and an intentionally unavailable WebGL context. Screenshots include `monza-follow.png`, `monza-orbit-desktop.png` and `monza-overhead-mobile.png` under the command's output directory.
- Initial browser runs revealed that React mounts the Canvas fallback's React children even when the browser supports canvas. Using a callback effect there triggered the fallback on successful initialization. The final implementation keeps the canvas fallback passive and uses the existing renderer error and context-loss handling paths. The development optimizer also reloaded on first import of a lazy Three helper. Vite now pre-optimizes the 3D imports in development while the scene component still loads on demand.

To reproduce manually, open the Monza race story, open the Norris pit-stop replay moment and choose **Open 3D view**. Switch between **Orbit**, **Top** and **Follow**. In Follow, change the selected driver to Piastri, then advance ten seconds. The badge and fidelity readout track the selected driver, while the workspace maintains one replay clock.

Source and license evidence for the cached replay is recorded in [Monza 2025 replay](REPLAY_2025_MONZA.md) and the [reference repository audit](REFERENCE_REPOS.md).

### Exploratory render timing

A one-off Playwright script opened the same Monza moment in each view at 1440 × 900. It clicked **Play replay** at 1× and sampled `requestAnimationFrame` intervals for about 2.4 seconds from each start, reloading the watch URL between modes. It used local FastAPI and Vite with headless Chromium 156.0.8078.4. Other browser tests overlapped this probe, and the modes ran in a fixed sequence with one sample each.

| View | Callbacks | Window (ms) | Median interval (ms) | P95 interval (ms) |
| --- | ---: | ---: | ---: | ---: |
| 2D | 130 | 2405.9 | 16.7 | 49.9 |
| Orbit | 86 | 2411.2 | 16.7 | 66.7 |
| Follow | 94 | 2403.3 | 16.7 | 66.7 |

These measurements report browser callback cadence under local load. Hardware presentation, mobile GPU performance and sustained frame rates remain unmeasured.

### Repeated production-preview sample

`F1LAB_REVIEW_URL=http://127.0.0.1:5197 node apps/web/scripts/benchmark-circuit.cjs docs/evidence/apex-phase-ii/circuit-benchmark.json` warmed playback for each mode, then sampled nine windows of roughly 1.75 seconds with a rotated mode order. The same Monza replay was used at 1440×900 with Chromium 156.0.8078.4. The 2D and Orbit P95 callback interval ranged from 16.7–16.8 ms. Follow measured 16.7 ms in each of its three windows. Pooled visual conclusions would be premature. The renderer reported ANGLE Vulkan with SwiftShader, so this verifies local software rendering and callback cadence. Testing with a physical GPU and recording displayed frames are still open. [Raw benchmark](evidence/apex-phase-ii/circuit-benchmark.json)
