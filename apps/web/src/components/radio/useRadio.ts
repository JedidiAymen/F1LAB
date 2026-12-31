import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { fetchRadio, type RadioClip, type RadioFeed } from './radio-api'
import {
  defaultRadioFilters, filterRadio, radioChronological, visibleRadioClips,
  type RadioAutoplayPreferences, type RadioReplayTime,
} from './radio-policy'
import { RadioPlayer } from './radio-player'

type RadioInput = Omit<RadioReplayTime, 'hideSpoilers'> & {
  selectedId: string | null
  favoriteId?: string | null
  hideSpoilers?: boolean
}

type RadioResult = {
  slug: string
  attempt: number
  feed: RadioFeed | null
  error: string | null
}

const noClips: readonly RadioClip[] = []

export function useRadio({
  slug, seconds, playing, speed, seekRevision, selectedId, favoriteId = null, hideSpoilers = false,
}: RadioInput) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<RadioResult | null>(null)
  const [filters, setFilters] = useState(defaultRadioFilters)
  const [autoplay, setAutoplay] = useState<RadioAutoplayPreferences>({
    favorite: false,
    selected: false,
    important: false,
  })
  const [player] = useState(() => new RadioPlayer())
  const playback = useSyncExternalStore(player.subscribe, player.getSnapshot, player.getSnapshot)

  useEffect(() => {
    if (!slug) return
    const controller = new AbortController()
    fetchRadio(slug, controller.signal).then((feed) => {
      if (!controller.signal.aborted) {
        setResult({ slug, attempt, feed: { ...feed, events: feed.events.toSorted(radioChronological) }, error: null })
      }
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setResult({ slug, attempt, feed: null, error: error instanceof Error ? error.message : 'Team radio is unavailable.' })
      }
    })
    return () => controller.abort()
  }, [slug, attempt])

  const sessionResult = result?.slug === slug && result?.attempt === attempt ? result : null
  const feed = sessionResult?.feed ?? null
  const clips = feed?.events ?? noClips
  const cutoff = hideSpoilers ? seconds : Infinity
  const followedId = favoriteId ?? selectedId
  const visibleClips = useMemo(() => visibleRadioClips(clips, cutoff), [clips, cutoff])
  const filteredClips = useMemo(() => filterRadio(visibleClips, filters, followedId), [visibleClips, filters, followedId])

  useEffect(() => player.dispose, [player])
  useEffect(() => {
    player.sync({ slug, seconds, playing, speed, seekRevision, hideSpoilers, clips: visibleClips, selectedId, favoriteId,
      autoplay: { ...autoplay, importanceThreshold: filters.importanceThreshold } })
  }, [player, slug, seconds, playing, speed, seekRevision, hideSpoilers, visibleClips, selectedId, favoriteId, autoplay, filters.importanceThreshold])

  const playClip = useCallback((id: string, keepEpisode = false) => {
    const clip = visibleClips.find((clip) => clip.id === id)
    if (clip && slug) player.play(clip, slug, keepEpisode)
  }, [player, slug, visibleClips])
  const activeClip = playback.slug === slug && playback.clip
    ? visibleClips.find((clip) => clip.id === playback.clip?.id) ?? null : null
  const activeDriverId = playback.status === 'playing' ? activeClip?.driver_id ?? null : null

  return {
    feed, loading: slug != null && sessionResult == null, error: sessionResult?.error ?? null,
    canListen: clips.some((clip) => clip.availability === 'playable'),
    retry: () => setAttempt((attempt) => attempt + 1),
    visibleClips, filteredClips, filters, setFilters, followedId, hideSpoilers,
    selectedId, favoriteId, autoplay, setAutoplay, speed, seconds,
    playback, activeClip, activeDriverId, playClip,
    pauseClip: player.pause, closeClip: player.close, seekClip: player.seek,
    setVolume: player.setVolume, toggleMute: player.toggleMute,
  }
}

export type RadioController = ReturnType<typeof useRadio>
