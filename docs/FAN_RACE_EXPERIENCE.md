# F1LAB race stories

F1LAB opens with a race library and features the 2025 Italian Grand Prix. The Monza story pairs the existing circuit outline with five authored moments drawn from the local replay and checked against [Formula 1’s race recap](https://www.formula1.com/en/latest/article/verstappen-charges-to-italian-gp-win-over-norris-and-piastri.6J7R9E9tzOI9Asy6HBmoVf). [MultiViewer’s Race Trace](https://multiviewer.io/docs/usage/race-trace) informed the use of a labeled gap and pit markers.

## Reproduce

1. From the repository root, start the API with `.venv/bin/uvicorn f1_racelab.api:app --host 127.0.0.1 --port 8022`.
2. From `apps/web`, run `F1LAB_API_URL=http://127.0.0.1:8022 npm run dev -- --host 127.0.0.1 --port 5192`.
3. Open `http://127.0.0.1:5192/` and choose **Explore Monza 2025**. Use **Replay this moment** beside **Norris loses time in the pits**.
4. The replay pauses at 4055.629 session seconds with Norris and Piastri selected. Choose the L46 stop in **Driver battle** to seek to the recorded stop at 4070.629 seconds. Open **3D view** to see the same replay time in orbit or overhead.
5. Use **Hide spoilers** to mask the story on this browser. Use **Analysis** in the race library to return to the timing, strategy and research tools.

The source pack is OpenF1 session 9912. Monza’s authored moments use the race start, Verstappen’s stop on lap 37, Piastri’s stop on lap 45, Norris’s stop on lap 46, and the chequered flag. Monaco and São Paulo use supported provider events. The local data rebuild and source terms are in [Replay 2025 Monza](REPLAY_2025_MONZA.md).

## Contracts and visual decisions

- The race story lives at `/race/:slug`. Replay uses `/race/:slug/watch` with an optional `moment` source-event ID. A chapter jump pauses after seeking to the source event minus 15 seconds, clamped to race start. Previous and next use the same chapter index and seek function. The original workbench is at `/race-control`.
- `GET /api/v1/replay/{slug}/timeline?step=5` adds a `battle_gaps` series to each driver. A first-place car has gap zero. A missing, expired or explicitly lapped gap is null. The chart plots the second driver’s gap to the leader minus the first driver’s, in seconds, at common sample times. A positive value means the first driver is ahead. Clicks and keyboard input seek the canonical replay time. A pit marker uses its source timestamp even when the sampled chart line has a gap.
- The tyre strip uses only stints visible in the canonical snapshot. Its compound changes and the provider’s timed stop can have different event boundaries. In Compare laps, speed and delta appear first and more channels are available by request.
- The 3D canvas constructs a flat ribbon from the source-derived XY trace and draws procedural, directional silhouettes. Shape, scale, placement, and heading are approximate. The orbit and overhead cameras preserve the replay clock. Camera changes ease over about 400 ms. Reduced motion makes camera changes immediate, removes the panel fade and disables free orbit. Unsupported or lost WebGL returns to 2D. The selected driver’s name stays visible when the pack has no car location during their pit stop.
- Spoiler mode is a local preference. It hides editorial outcomes, future markers and plots, and limits seeking to time already seen. Direct chapter links start at race start when this preference is active. During the spoiler-safe replay, retrospective lab views remain accessible separately through Analysis.
- Circuit artwork is rendered from F1LAB’s existing replay geometry. The story uses warm paper, asphalt black and restrained race red. The replay uses a dark ground with a lighter track, legible car labels, and a two-driver chart alongside the circuit.

## Desktop, mobile, and motion

- [Monza story on desktop](images/fan-race-monza-story-desktop.png)
- [Monza replay and battle on desktop](images/fan-race-monza-battle-desktop.png)
- [Monza in 3D on desktop](images/fan-race-monza-orbit-desktop.png) and [mobile](images/fan-race-monza-overhead-mobile.png)
- [Monza story on mobile](images/fan-race-monza-story-mobile.png)
- [Monza replay and battle on mobile](images/fan-race-monza-battle-mobile.png)
- [Desktop interaction recording](images/fan-race-motion-desktop.webm) and [reduced-motion mobile recording](images/fan-race-motion-reduced.webm)
