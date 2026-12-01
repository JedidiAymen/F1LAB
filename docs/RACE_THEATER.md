# Race Theater

The Race Theater is available under a race story's watch page. The circuit remains the main view and the driver selector, battle chart, tyre history, saved moment, radio and transport share its session.

## Replay clock

The browser clock produces a requested session-relative time in seconds. The scrubber can show that request while the fetch is pending. ReplayWorkspace combines the latest accepted RaceState and the request's seek revision into one committed frame. The timing tower, circuit, battle chart, radio, historical weather, strategy fork and spoiler cutoffs use the committed timestamp. An aborted or superseded response cannot replace the current frame. The session summary's synchronization attribute remains false until requested and accepted timestamps match to a millisecond.

The seek revision distinguishes an explicit jump from a normal playback tick. TrackMap and Circuit3D enable interpolation during contiguous playback and snap to the accepted state on an explicit seek, including a jump within the normal interpolation window. Radio queues and playback also reset on a committed seek. Confirmed frames update the automatic resume position and the furthest replay time used by spoiler-mode seeks. A severely delayed service may still stall playback because the client cancels superseded state requests.

## Saved race moment

Use **Save moment** below the replay to capture the confirmed timestamp and followed driver. Use **Return to** to pause the shared clock, seek to that exact second and restore the saved driver when still available in the pack. The browser stores one saved moment for each race independently of automatic resume. With spoilers hidden, a saved moment beyond the currently confirmed time stays hidden until playback reaches it again.

## Desk links

The analysis desk accepts direct links for [Strategy Lab](/race-control?analysis=strategy) and [Compare laps](/race-control?view=telemetry). Optional query parameters select the session (`session=monaco-2023`), What-If Lab (`analysis=strategy&strategy=whatif`) or a research view (`analysis=research&research=prediction`). The existing radio and research links still work. Browser back, forward and reload restore the requested workspace. Navigating among views for one session preserves the mounted replay clock.

## Verification

Starting source was `b3166dc514133140b5c98440d215c8e8f110c57e`. The real Monza pack supplied the historical timing and driver. Existing source coverage and provenance are in [REPLAY_2025_MONZA.md](REPLAY_2025_MONZA.md). The delayed-radio case uses generated clip metadata against the real state endpoint. It makes no claim about historical media rights or playback availability.

Run from `apps/web` with the cached Monza and Monaco packs and Playwright Chromium installed.

```sh
npm run test:e2e -- fan-race.spec.ts radio.spec.ts apex.spec.ts --grep 'saved Monza moment|matching canonical frame|desk links restore' --output=/tmp/f1lab-theater-final --reporter=list
npm run test:unit
npm run lint
npm run build
```

The three focused Chromium cases passed in 13.7 seconds with Node 22.23.2, npm 10.9.8, Playwright 1.64.1 and Python 3.12.14. The saved Monza moment returned to 4055.629 seconds and driver 4 (Norris) after navigation. Returning to the opening frame with spoilers on hid the saved late-race jump. Holding the 10-second state response kept a synthetic 5-second radio entry hidden until that frame was accepted. Build output still reports the existing chunk-size warning.

The desk case verified a Monaco Compare laps deep link through reload, Strategy navigation and browser Back. The saved-moment case captured the 390 px layout under `/tmp/f1lab-theater-final`. The broader run passed eight tests. Two 3D cases reached the 2D fallback in that run while the 3D scene was under active revision.

The existing real Monza pit-fork regression also passed in 7.7 seconds. It checked recorded versus simulated pit laps at 390 px and 1440 px and restored the same paused race time after closing the fork and switching workspaces. Run it with `npm run test:e2e -- replay.spec.ts --grep 'Monza pit fork' --output=/tmp/f1lab-theater-fork --reporter=list`.

## Closest battle

The fan replay's **Closest battle** control suggests the shortest positive provider interval at the confirmed playhead. It requires two uniquely ranked adjacent cars on the same recorded lap, both outside the pits and still running. The trailing car's observed interval must be numeric and at most 1.5 seconds. The choice breaks a tie by the more forward position. It is a timing comparison, so the displayed number can differ from physical separation. The replay source expires the interval observation after 10 seconds. Independent provider streams can still disagree temporarily at a crossing or position change, and the same-lap guard can omit a genuine battle as a car crosses the line.

The suggestion is suppressed on neutralization, suspended or finished frames and when the race phase is unavailable. The track-state provider can report running without a confirmed flag, as it does for Monza 2025, so the card identifies that uncertainty. Local yellow flag coverage depends on the provider's session status. Follow updates the current driver and battle chart without changing the playhead. When the preferred suggestion changes, the viewer's chosen pair stays selected.

The browser test uses the cached Monza 2025 race. At 4055.629 seconds the accepted frame suggests TSU vs LAW at 0.831 s. A keyboard action selects Tsunoda and loads their chart while preserving the exact time. Seeking back to zero removes the suggestion while preserving the chosen pair. The unit cases use synthetic frames to cover neutralization, ambiguous rank, same-lap checks, pit status, retirements, and missing or lapped intervals.

```sh
F1LAB_E2E_WEB_PORT=5186 F1LAB_E2E_API_PORT=8016 npm run test:e2e -- fan-race.spec.ts --grep 'closest confirmed battle' --output=/tmp/f1lab-theater-battle --reporter=list
```

Final mobile Chromium result was one pass in 6.8 seconds. The inspected mobile capture (`monza-battle-suggestion-mobile.png`) was written under the test output directory and verifies the keyboard focus ring, accurate interval, flag qualification, and clear separation above the fixed transport. Targeted ESLint, the frontend unit suite, and `git diff --check` also passed.
