import { TrackPath, type CarSample, type RaceMotion } from './motion.ts'

/** `turn` counts laps in the motion data, which can differ from the lap number after an extra formation lap. */
export type LapWindow = { lap: number; turn: number; start: number; seconds: number }
export type OfficialLap = { lap: number; end: number; seconds: number }
export type LapChoice = { driverId: string; lap: number }
export type DuelRow = { s: number; gap: number; speeds: [number, number] }
export type CornerRow = { number: number; s: number; gained: number; gap: number; speeds: [number, number] }

const blank = (): CarSample => ({ s: 0, d: 0, speedMps: 0, accel: 0 })

/** Time a car first reaches a distance, to a millisecond. Distance never decreases, so bisection is safe. */
function timeAt(motion: RaceMotion, driverId: string, distance: number, low: number, high: number): number {
  const sample = blank()
  while (high - low > .001) {
    const middle = (low + high) / 2
    if (motion.sample(driverId, middle, sample) && sample.s >= distance) high = middle
    else low = middle
  }
  return high
}

/** How far the motion may be from the timing line when official timing says the car crossed it. */
const lineTolerance = 40

/** Official laps that the motion data agrees with. Lap 1 is left out because it begins from the grid. */
export function lapWindows(motion: RaceMotion, driverId: string, official: OfficialLap[]): LapWindow[] {
  const from = blank(), to = blank(), length = motion.track.length_m
  return official.flatMap(({ lap, end, seconds }) => {
    if (lap < 2 || !motion.sample(driverId, end - seconds, from) || !motion.sample(driverId, end, to)) return []
    const turn = Math.round(to.s / length)
    if (Math.abs(to.s - turn * length) > lineTolerance || Math.abs(from.s - (turn - 1) * length) > lineTolerance) return []
    return [{ lap, turn, start: end - seconds, seconds }]
  })
}

export function fastestLap(laps: LapWindow[]) {
  return laps.length ? laps.reduce((best, lap) => lap.seconds < best.seconds ? lap : best) : undefined
}

/** Lap 2 against lap 1 of a pair: positive gap means the second lap is behind at that point. */
export function duelTrace(motion: RaceMotion, pair: [LapChoice, LapChoice], windows: [LapWindow, LapWindow], step = 20): DuelRow[] {
  const length = motion.track.length_m, sample = blank(), rows: DuelRow[] = []
  const last: [number, number] = [windows[0].start, windows[1].start]
  // Official times pin both ends of the lap; the motion fills in between.
  const base: [number, number] = [0, 0], span: [number, number] = [0, 0]
  for (const i of [0, 1] as const) {
    motion.sample(pair[i].driverId, windows[i].start, sample); base[i] = sample.s
    motion.sample(pair[i].driverId, windows[i].start + windows[i].seconds, sample); span[i] = sample.s - base[i]
  }
  for (let s = 0; s <= length; s = s + step > length && s < length ? length : s + step) {
    const speeds: [number, number] = [0, 0], spent: [number, number] = [0, 0]
    for (const i of [0, 1] as const) {
      const at = timeAt(motion, pair[i].driverId, base[i] + s * span[i] / length, last[i], windows[i].start + windows[i].seconds)
      motion.sample(pair[i].driverId, at, sample)
      last[i] = at; spent[i] = at - windows[i].start; speeds[i] = sample.speedMps * 3.6
    }
    rows.push({ s, gap: spent[1] - spent[0], speeds })
  }
  return rows
}

export type Section = { from: number; to: number; gained: number; winner: 0 | 1 | null }

/** The lap in equal lengths. `gained` is the time the second lap lost there; under 5 ms counts as level. */
export function sections(rows: DuelRow[], count: number): Section[] {
  const length = rows.at(-1)?.s ?? 0
  const gapAt = (s: number) => {
    const next = Math.max(1, rows.findIndex((row) => row.s >= s)), a = rows[next - 1], b = rows[next]
    return a.gap + (b.gap - a.gap) * (s - a.s) / (b.s - a.s || 1)
  }
  return Array.from({ length: count }, (_, i) => {
    const from = length * i / count, to = length * (i + 1) / count, gained = gapAt(to) - gapAt(from)
    return { from, to, gained, winner: Math.abs(gained) < .005 ? null : gained > 0 ? 0 : 1 }
  })
}

const flatOut = 290

/** Slowest point of each bend and the time the second lap loses from the previous bend to this one's exit. */
export function cornerTable(motion: RaceMotion, rows: DuelRow[]): CornerRow[] {
  const at = (s: number) => rows.reduce((best, row) => Math.abs(row.s - s) < Math.abs(best.s - s) ? row : best)
  let previous = 0
  return new TrackPath(motion.track).corners().flatMap(({ s }, index) => {
    const near = rows.filter((row) => Math.abs(row.s - s) <= 60)
    const gap = at(Math.min(motion.track.length_m, s + 60)).gap
    const row = { number: index + 1, s, gap, gained: gap - previous,
      speeds: [0, 1].map((i) => Math.min(...near.map((entry) => entry.speeds[i]))) as [number, number] }
    // A kink taken flat out decides nothing, so its time counts towards the next real bend.
    if (Math.min(...row.speeds) > flatOut) return []
    previous = gap
    return [row]
  })
}

export function lapTime(seconds: number, digits = 3) {
  const minutes = Math.floor(seconds / 60)
  return `${minutes}:${(seconds - minutes * 60).toFixed(digits).padStart(digits + 3, '0')}`
}
