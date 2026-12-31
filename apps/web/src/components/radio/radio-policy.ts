import type { RadioClip } from './radio-api.ts'

export const IMPORTANT_RADIO_SCORE = 60
export const MAX_RADIO_AUTOPLAY_SPEED = 2

export type RadioFilters = {
  mode: 'all' | 'important' | 'driver'
  driver: string
  team: string
  importance: '' | 'important' | 'routine'
  importanceThreshold: number
  category: string
  search: string
}

export const defaultRadioFilters: RadioFilters = {
  mode: 'all',
  driver: '',
  team: '',
  importance: '',
  importanceThreshold: IMPORTANT_RADIO_SCORE,
  category: '',
  search: '',
}

export type RadioAutoplayPreferences = {
  favorite: boolean
  selected: boolean
  important: boolean
  /** Every published message, in race order of arrival. */
  everyone?: boolean
  importanceThreshold?: number
}

export type RadioReplayTime = {
  slug: string | null
  seconds: number
  playing: boolean
  speed: number
  seekRevision: number
  hideSpoilers: boolean
}

export function radioAudioUrl(clip: RadioClip): string | null {
  const url = clip.recording_url
  if (clip.availability !== 'playable' || !url) return null

  try {
    const relativeOrigin = 'https://radio.invalid'
    if (url.startsWith('/')) {
      const parsed = new URL(url, relativeOrigin)
      return !url.startsWith('//') && parsed.origin === relativeOrigin
        ? parsed.pathname + parsed.search + parsed.hash : null
    }
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : null
  } catch {
    return null
  }
}

export function isImportant(clip: RadioClip, threshold = IMPORTANT_RADIO_SCORE): boolean {
  return clip.importance >= threshold
}

export function radioChronological(a: RadioClip, b: RadioClip): number {
  return a.seconds - b.seconds || a.id.localeCompare(b.id, 'en')
}

export function visibleRadioClips(clips: readonly RadioClip[], cutoff: number): readonly RadioClip[] {
  if (cutoff === Infinity) return clips
  return clips.filter((clip) => clip.seconds <= cutoff).map((clip) => {
    if (clip.related_seconds == null || clip.related_seconds <= cutoff) return clip
    return {
      ...clip,
      importance: 0,
      category: 'unclassified',
      reason: 'Race context is hidden until the replay reaches it.',
      related_event_id: null,
      related_seconds: null,
    }
  })
}

export function filterRadio(
  clips: readonly RadioClip[], filters: RadioFilters, followedId: string | null,
): RadioClip[] {
  const terms = filters.search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return clips.filter((clip) => {
    const important = isImportant(clip, filters.importanceThreshold)
    if (filters.mode === 'important' && !important) return false
    if (filters.mode === 'driver' && clip.driver_id !== followedId) return false
    if (filters.driver && clip.driver_id !== filters.driver) return false
    if (filters.team && clip.team !== filters.team) return false
    if (filters.category && clip.category !== filters.category) return false
    if (filters.importance === 'important' && !important) return false
    if (filters.importance === 'routine' && important) return false
    if (terms.length === 0) return true

    const metadata = [
      clip.driver_id, clip.acronym, clip.driver_name, clip.team, clip.category, clip.reason, clip.observed_at,
    ].join(' ').toLowerCase()
    return terms.every((term) => metadata.includes(term))
  })
}

export function radioClockReset(previous: RadioReplayTime, next: RadioReplayTime): boolean {
  return previous.slug !== next.slug || previous.seekRevision !== next.seekRevision || previous.seconds > next.seconds
}

export function crossedRadioClips(
  clips: readonly RadioClip[], previous: RadioReplayTime, next: RadioReplayTime,
): RadioClip[] {
  if (!previous.playing || !next.playing ||
      Math.max(previous.speed, next.speed) > MAX_RADIO_AUTOPLAY_SPEED ||
      radioClockReset(previous, next)) return []

  return clips.filter((clip) => clip.seconds > previous.seconds && clip.seconds <= next.seconds)
}

export function orderRadioQueue(
  clips: readonly RadioClip[],
  preferences: RadioAutoplayPreferences,
  selectedId: string | null,
  favoriteId: string | null,
): RadioClip[] {
  const seen = new Set<string>()
  return clips.filter((clip) => {
    if (seen.has(clip.id) || !radioAudioUrl(clip)) return false
    const eligible = preferences.everyone === true ||
      (preferences.favorite && clip.driver_id === favoriteId) ||
      (preferences.selected && clip.driver_id === selectedId) ||
      (preferences.important && isImportant(clip, preferences.importanceThreshold))
    if (eligible) seen.add(clip.id)
    return eligible
  }).sort((a, b) =>
    Number(b.driver_id === favoriteId) - Number(a.driver_id === favoriteId) ||
    b.importance - a.importance || radioChronological(a, b),
  )
}

export type RadioCluster = { seconds: number; clips: RadioClip[] }

export function clusterRadio(
  clips: readonly RadioClip[], start: number, end: number, width: number, markerWidth = 28,
): RadioCluster[] {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || width <= 0) return []
  const secondsPerMarker = (end - start) * markerWidth / width
  const clusters: RadioCluster[] = []
  const inWindow = clips.filter((clip) => clip.seconds >= start && clip.seconds <= end).sort(radioChronological)
  for (const clip of inWindow) {
    const group = clusters.at(-1)
    if (group && clip.seconds - group.seconds < secondsPerMarker) {
      group.clips.push(clip)
    } else {
      clusters.push({ seconds: clip.seconds, clips: [clip] })
    }
  }
  return clusters
}
