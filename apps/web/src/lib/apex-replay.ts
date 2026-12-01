import type { TrackStatusObservation } from './session-context.ts'

export type ReplayBookmark = { slug: string; seconds: number; driverId: string | null }
const KEY = 'f1lab-apex-replay'
const FAVORITE = 'f1lab-apex-favorites'

function read<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null } catch { return null }
}

function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* storage is optional */ }
}

export function readBookmark(): ReplayBookmark | null {
  const item = read<ReplayBookmark>(KEY)
  return item && typeof item.slug === 'string' && Number.isFinite(item.seconds) && item.seconds >= 0
    && (item.driverId === null || typeof item.driverId === 'string') ? item : null
}

export function saveBookmark(bookmark: ReplayBookmark) {
  if (bookmark.seconds > 0) write(KEY, bookmark)
}

export function readSavedMoment(slug: string): Omit<ReplayBookmark, 'slug'> | null {
  const item = read<Omit<ReplayBookmark, 'slug'>>(`f1lab-apex-moment:${slug}`)
  return item && Number.isFinite(item.seconds) && item.seconds >= 0
    && (item.driverId === null || typeof item.driverId === 'string') ? item : null
}

export function saveMoment({ slug, ...moment }: ReplayBookmark) {
  write(`f1lab-apex-moment:${slug}`, moment)
}

export function readFavorite(slug: string): string | null {
  const value = read<Record<string, string | null>>(FAVORITE)?.[slug]
  return typeof value === 'string' ? value : null
}

export function saveFavorite(slug: string, driverId: string | null) {
  write(FAVORITE, { ...read<Record<string, string | null>>(FAVORITE), [slug]: driverId })
}

type RankedFrame = { session_time_seconds: number; drivers: Record<string, { position: number | null }> }

export function positionChanges(previous: RankedFrame | null, next: RankedFrame, continuous: boolean) {
  if (!continuous || !previous || next.session_time_seconds <= previous.session_time_seconds
    || next.session_time_seconds - previous.session_time_seconds > 4) return {}
  const changes: Record<string, number> = {}
  for (const [id, driver] of Object.entries(next.drivers)) {
    const before = previous.drivers[id]?.position
    if (before != null && driver.position != null && before !== driver.position) changes[id] = before - driver.position
  }
  return changes
}

type BattleDriverState = {
  position: number | null
  lap: number | null
  interval_ahead_seconds: number | null
  interval_ahead_text: string | null
  in_pit: boolean
  retired: boolean
}

/** Choose one close timing interval from the current running order. */
export function closestBattle(
  drivers: Record<string, BattleDriverState>,
  status: TrackStatusObservation['signal']['status'] | undefined,
) {
  if (status !== 'green' && status !== 'running_unknown') return null
  const positions = new Map<number, [string, BattleDriverState][]>()
  for (const [id, driver] of Object.entries(drivers)) {
    if (driver.position == null || driver.position < 1) continue
    const entries = positions.get(driver.position) ?? []
    entries.push([id, driver])
    positions.set(driver.position, entries)
  }

  let closest: { pair: [string, string]; interval: number; position: number } | null = null
  for (const [position, aheadEntries] of positions) {
    const behindEntries = positions.get(position + 1)
    if (aheadEntries.length !== 1 || behindEntries?.length !== 1) continue
    const [aheadId, ahead] = aheadEntries[0]
    const [behindId, behind] = behindEntries[0]
    if (ahead.retired || behind.retired || ahead.in_pit || behind.in_pit) continue
    if (ahead.lap == null || ahead.lap < 1 || ahead.lap !== behind.lap) continue
    const interval = behind.interval_ahead_seconds
    if (interval == null || !Number.isFinite(interval) || interval <= 0 || interval > 1.5 || behind.interval_ahead_text) continue
    if (!closest || interval < closest.interval || (interval === closest.interval && position < closest.position)) {
      closest = { pair: [aheadId, behindId], interval, position }
    }
  }
  return closest
}
