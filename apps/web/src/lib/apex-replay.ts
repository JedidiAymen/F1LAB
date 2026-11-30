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
