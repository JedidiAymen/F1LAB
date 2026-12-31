export type LapOdds = { lap: number; seconds: number; win: Record<string, number>; podium: Record<string, number> }
export type WinOddsData = { slug: string; history_races: number; laps: LapOdds[] }
export type Swing = { lap: number; seconds: number; driverId: string; from: number; to: number }

/** Drivers who ever had a real chance, most likely winner first. */
export function contenders(laps: LapOdds[], limit = 5, floor = .05): string[] {
  const peak = new Map<string, number>()
  for (const row of laps) for (const [id, value] of Object.entries(row.win)) peak.set(id, Math.max(peak.get(id) ?? 0, value))
  return [...peak].filter(([, value]) => value >= floor).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id)
}

/** Laps where the favourite's or a rival's chance moved most, at least three laps apart. */
export function swings(laps: LapOdds[], limit = 4, floor = .12): Swing[] {
  const found: Swing[] = []
  for (let i = 1; i < laps.length; i++) {
    let best: Swing | null = null
    for (const id of new Set([...Object.keys(laps[i].win), ...Object.keys(laps[i - 1].win)])) {
      const from = laps[i - 1].win[id] ?? 0, to = laps[i].win[id] ?? 0
      if (!best || Math.abs(to - from) > Math.abs(best.to - best.from)) best = { lap: laps[i].lap, seconds: laps[i].seconds, driverId: id, from, to }
    }
    if (best && Math.abs(best.to - best.from) >= floor) found.push(best)
  }
  const kept: Swing[] = []
  for (const swing of found.sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from)))
    if (kept.length < limit && kept.every((other) => Math.abs(other.lap - swing.lap) >= 3)) kept.push(swing)
  return kept.sort((a, b) => a.lap - b.lap)
}
