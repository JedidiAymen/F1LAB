# Overdrive visual review

This review compares the four original Phase II screenshots with the implemented Overdrive experience. See [creative direction and asset provenance](OVERDRIVE_CREATIVE_DIRECTION.md) for the starting audit, decision, rendered concepts and source references.

## Review criteria

The homepage passes only if its image, layout and browsing experience are visually distinct across race selections. The driver grid and profiles should identify a driver through event-specific numbers, colors, names and recorded details. In the theater, the scene should dominate and playback should remain reachable. The 3D view should show discernible open-wheel cars, ground and track surfaces, and meaningful camera changes without altering the committed historical frame.

## Reproduce

1. Start the existing replay API using `.venv/bin/uvicorn f1_racelab.api:app --host 127.0.0.1 --port 8012`.
2. Build with `npm --prefix apps/web run build`, then start the preview with `F1LAB_API_URL=http://127.0.0.1:8012 npm --prefix apps/web run preview -- --host 127.0.0.1 --port 5208 --strictPort`.
3. Run `F1LAB_REVIEW_URL=http://127.0.0.1:5208 node apps/web/scripts/capture-overdrive.cjs /tmp/f1lab-overdrive` from the repository root. The capture records normal motion at desktop and phone viewports against the existing historical API. Add `--video-only` to avoid full-page stills changing the recording viewport.

## Running visual evidence

These captures use the production build, Chromium, the existing local historical API, and normal motion. The two videos follow the homepage through the roster and profile, change Grand Prix, launch Race Theater, jump to a recorded highlight and play in Follow. Additional camera changes in the recording use the same replay.

| Screen | Desktop 1440 × 1000 | Mobile 390 × 844 |
| --- | --- | --- |
| Homepage | [Full page](overdrive/review/homepage-1440.jpg) | [Full page](overdrive/review/homepage-390.jpg) |
| Drivers and teams | [Drivers](overdrive/review/drivers-1440.jpg) · [Teams](overdrive/review/teams-1440.jpg) | [Drivers](overdrive/review/drivers-390.jpg) |
| Driver profile | [Lando Norris](overdrive/review/profile-1440.jpg) | [Lando Norris](overdrive/review/profile-390.jpg) |
| Race Theater | [Broadcast overview](overdrive/review/theater-1440.jpg) | [Broadcast overview](overdrive/review/theater-390.jpg) |
| 3D cameras | [Top](overdrive/review/camera-top-1440.jpg) · [Follow](overdrive/review/camera-follow-1440.jpg) · [Chase](overdrive/review/camera-chase-1440.jpg) · [Battle](overdrive/review/camera-battle-1440.jpg) | [Follow](overdrive/review/camera-follow-390.jpg) |
| Recorded journey | [Desktop video](overdrive/review/journey-1440.mp4) | [Mobile video](overdrive/review/journey-390.mp4) |

[Monaco race artwork in the picker](overdrive/review/grand-prix-monaco.jpg) · [São Paulo race artwork in the picker](overdrive/review/grand-prix-brazil.jpg) · [Measured page overflow](overdrive/review/viewport.json)

## Coverage and source quality

| Event | Drivers | Teams | Classification records | Scheduled laps |
| --- | ---: | ---: | ---: | ---: |
| Monza 2025 | 20 | 10 | 20 | 53 |
| São Paulo 2024 | 20 | 10 | 20 | 71 |
| Monaco 2023 | 20 | 10 | 20 | 78 |

Counts come from the local historical manifest and classification endpoints. Driver profiles show the selected race's result and teammate comparison. They link to the existing replay and telemetry entry points, with availability determined by the source. No new audio rights or historical coverage were added.

Theater camera tests inspect the committed replay second before and after view changes. The normal-motion journey uses Monza lap 46, jumping to a committed 4055.629 seconds, then resuming playback in Follow. Focus and Battle draw from committed observations. Positions can be estimated and timing gaps appear when the feed supplies the required information.

## Independent review and limitations

The independent visual reviewer compared baseline and running desktop and mobile captures. They confirmed the editorial homepage, driver-led roster, and scene-first theater were materially different from Phase II. They found a mobile overlay collision, excess whitespace before the homepage footer, and thin road seams and intersecting kerbs on tight bends. The lead moved the label and event cue, reduced the footer gap, and tapered the illustrative road edge around high curvature. The linked captures show the revised build. Product owner acceptance remains open.

- The original reference collage was unavailable. Review used the brief's description, public references, and original studies.
- Driver cards use one original generic helmet scaffold. Driver numbers, team colors and recorded event details provide individual identity. No official portraits were sourced.
- The open-wheel car meshes and scenery are original procedural assets. Track width, kerbs, vegetation, architecture and elevation are illustrative. Thin seams and occasional visual overlaps are possible at crowded starts and on source traces with sharp turns. This milestone does not include a surveyed environment or external GLB car.
- Broadcast has a composed overview and manual camera selection. A director that automatically cuts between battles or builds a broadcast sequence remains open. Camera controls and transport remain independently operable.
- Chrome software WebGL supports repeatable comparisons on this machine. Results cannot establish frame rates on consumer GPUs. Physical mobile hardware, Safari, assistive technology, and high-refresh displays remain unverified.

## Regression evidence

The production Vite build and ESLint pass. Vite 8.3.2 reports compressed sizes of about 169 KB for the entry JavaScript and 253 KB for the lazy 3D bundle. It warns that their minified sizes exceed 500 KB. The 3D chunk stays out of the initial homepage and Engineer views. Changes introduce no new runtime dependencies.

| Command | Result |
| --- | --- |
| `npm --prefix apps/web run build` | Passed TypeScript and Vite production build |
| `npm --prefix apps/web run lint` | Passed |
| `npm --prefix apps/web run test:unit` | 32 passed |
| `F1LAB_E2E_BASE_URL=http://127.0.0.1:5208 npm --prefix apps/web run test:e2e` | 51 passed in Chromium, including the existing and new browser regression cases |
| `.venv/bin/pytest -q -rs --disable-warnings` | 290 passed, 11 skipped, 213 warnings |

Node 22.23.2 and Python 3.12.14 were used. Backend sources, tests, and dependency manifests match the `cf29edd` baseline. The Python skips were limited to optional packages absent in the shared environment. Six checks require DuckDB, two require PyTorch, two require PySpark, and one requires Delta Lake. The browser run had no skips. Browser checks covered keyboard-triggered replay interactions, reduced-motion behavior and horizontal fit at 360, 390, 768, 1280, 1440 and 1920 pixels. The normal-motion captures were recorded separately.

The first integration run surfaced stale selectors for the two Battle controls and the renamed 3D label. The tests now select the specific control group and assert that the follow label still tracks the selected driver. Final regression results are above.

## Rendering benchmark

Chromium 156.0.8078.4 used SwiftShader software WebGL on an Intel Core i7-13650HX at 1440 × 900. Each mode sampled 1.75 seconds of browser animation-frame callback intervals at the same Monza replay bookmark. Mode order rotated over three runs. The intervals measure browser scheduling under this workload. They do not measure presented video frames or predict GPU performance.

| Mode | Median callback interval | 95th-percentile interval |
| --- | ---: | ---: |
| 2D | 16.7 ms | 16.7–16.8 ms |
| 3D Orbit | 50.0 ms | 66.7–66.8 ms |
| 3D Follow | 50.0–66.6 ms | 66.7–66.8 ms |

Replay advanced in every run. The 3D pass shows a substantial cost under software WebGL. The earlier Phase II scene recorded about 16.7–16.8 ms at the 95th percentile in Orbit and Follow with the same Chromium renderer. The Overdrive scene clips device pixel ratio to 1.3, uses shared simplified geometry for distant cars, instanced scenery, and stops continuous renders when paused. Adaptive resolution and accelerated hardware validation remain open. [Phase II benchmark](CIRCUIT_3D_ARCHITECTURE.md) · [Overdrive raw results](overdrive/review/rendering.json)

Reproduce on the local production preview with `F1LAB_REVIEW_URL=http://127.0.0.1:5208 node apps/web/scripts/benchmark-circuit.cjs docs/overdrive/review/rendering.json`.

## Owner feedback revision

The launch checkpoint covered the four flagship experiences. This revision extends the visual system to Archive and the three Grand Prix guides, adds a dedicated Constructors view with real team pairings, and replaces the generic helmet art with accredited editorial photos for all 26 current driver identities.

| Screen | Desktop | Mobile |
| --- | --- | --- |
| Opening | [Homepage](overdrive/refinement/home-1440.jpg) | [Homepage](overdrive/refinement/home-390.jpg) |
| Race guides and archive | [All three weekends and archive](overdrive/refinement/desktop.jpg) | [All three weekends and archive](overdrive/refinement/mobile.jpg) |
| Driver experience | [Grid](overdrive/refinement/grid-1440.jpg) · [Lando Norris](overdrive/refinement/profile-1440.jpg) | [Grid](overdrive/refinement/grid-390.jpg) · [Lando Norris](overdrive/refinement/profile-390.jpg) |
| Constructors | [Desktop](overdrive/refinement/constructors-1440.jpg) | [Mobile](overdrive/refinement/constructors-390.jpg) |
| Replay event groups | [Desktop](overdrive/refinement/race-event-dots-1440.jpg) | [Mobile](overdrive/refinement/race-event-dots-390.jpg) |
| Radio Center | [Desktop](overdrive/refinement/radio-1440.jpg) | [Mobile](overdrive/refinement/radio-390.jpg) |

[Normal-motion refinement walkthrough](overdrive/refinement/walkthrough.mp4)

Race-control and pit markers previously shared space as tiny overlapping hit targets. The replay transport now groups nearby marks into a labeled list and seeks to the selected event's original timestamp. Keyboard focus returns to the trigger after selection. The 2D car dots have a larger hit area and rendered 3D cars support pointer selection. Driver selection changes focus at the committed frame. The Radio Center query parameter deep links into the same replay and can be toggled without resetting time.

Radio Center has a chronological listening queue, previous and next authorized clip controls, progress and volume controls, and a filter for playable clips. The historical pack provides 32 Monza, 195 Monaco and 61 São Paulo metadata entries with zero authorized team-radio recordings. Browser audio playback and the end-of-clip state were tested with synthetic WAV fixtures. Public Formula 1 post-race episodes open on their publisher's pages and are hidden in spoiler mode. [Monza episode](https://www.formula1.com/en/latest/article/f1-nation-verstappens-dominance-mclaren-team-orders-and-the-tifosi-on-fine.1ca678ALEZ6EZSogRU70vh) · [São Paulo episode](https://www.formula1.com/en/latest/article/f1-nation-how-max-verstappen-drove-like-senna-and-schumacher-in-hall-of-fame.7bAOrxtsbp8zdBNbtWPNPv) · [Monaco episode](https://www.formula1.com/en/latest/article/f1-nation-magic-max-awesome-alonso-and-outstanding-ocon-its-our-monaco-gp.1vCvRf35vLakEF5RV9386D.1vCvRf35vLakEF5RV9386D)

Verification used the local production preview. Build and lint passed. All 57 Chromium browser tests and 33 web unit tests passed. Python recorded 290 passes and 11 skips for absent optional dependencies, with the same package environment and the same skip set as the previous checkpoint. The latest browser suite covers the 390px grouped timeline menu seeking to 215 seconds, a stationary 3D view selecting car 5 at 4055.629 seconds, radio navigation and spoiler gating, constructor filtering and attribution, and the three race guide links. Desktop and mobile captures had no horizontal overflow. The earlier accelerated GPU verification gap is still open.

For a local check, open `/race/monza-2025/watch?view=2d` on the production preview, activate the first grouped marker, and choose “GREEN LIGHT - PIT EXIT OPEN.” Open Radio Center from the same view and compare the committed clock before and after. The portrait coverage check resolves each replay manifest's driver acronyms against the local attribution manifest.

## Event photography and motion revision

Chromium captures show the new event photos, driver spotlight and expanded constructor pair. The video shows the normal-motion GSAP opening and scroll, Motion weekend photo changes, spotlight selection and navigation into the driver and constructor views.

| Surface | Desktop | Mobile |
| --- | --- | --- |
| Homepage and race selection | [Homepage](overdrive/photography/homepage-1440.jpg) · [Race picker](overdrive/photography/race-picker-1440.jpg) | [Homepage](overdrive/photography/homepage-390.jpg) · [Race picker](overdrive/photography/race-picker-390.jpg) |
| Drivers | [Spotlight](overdrive/photography/drivers-1440.jpg) · [Profile](overdrive/photography/profile-1440.jpg) | [Spotlight](overdrive/photography/drivers-390.jpg) · [Profile](overdrive/photography/profile-390.jpg) |
| Constructor lineup | [Desktop](overdrive/photography/constructors-1440.jpg) | [Mobile](overdrive/photography/constructors-390.jpg) |
| Race guides | [Monza](overdrive/photography/monza-2025-1440.jpg) · [Monaco](overdrive/photography/monaco-2023-1440.jpg) · [São Paulo](overdrive/photography/brazil-2024-1440.jpg) | [Monza](overdrive/photography/monza-2025-390.jpg) · [Monaco](overdrive/photography/monaco-2023-390.jpg) · [São Paulo](overdrive/photography/brazil-2024-390.jpg) |
| Normal-motion recording | [Desktop](overdrive/photography/journey-1440.mp4) | [Mobile](overdrive/photography/journey-390.mp4) |

Reproduce from the local production preview with `F1LAB_REVIEW_URL=http://127.0.0.1:5208 node apps/web/scripts/capture-overdrive-photography.cjs /tmp/f1lab-photo-motion`. Photography is served locally, and the GSAP module is loaded with the homepage route. All animation is suppressed under the reduced-motion preference. [Photo and license details](OVERDRIVE_CREATIVE_DIRECTION.md#event-photography-and-motion-revision)

The production build, lint, 33 web unit tests, and 58 Chromium browser tests passed. The normal-motion test observed an actual scroll-driven transform and activated the spotlight from the keyboard. The driver index and constructor detail fit 360, 390, 768, 1280, 1440 and 1920 pixels in a separate layout check. The production homepage chunk is approximately 48 KB compressed, with the entry chunk at approximately 168 KB compressed. Vite reports the existing entry and 3D minified size warning.
