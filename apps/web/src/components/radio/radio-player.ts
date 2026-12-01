import type { RadioClip } from './radio-api.ts'
import {
  crossedRadioClips,
  MAX_RADIO_AUTOPLAY_SPEED,
  orderRadioQueue,
  radioAudioUrl,
  radioClockReset,
  type RadioAutoplayPreferences,
  type RadioReplayTime,
} from './radio-policy.ts'

type Status = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'blocked' | 'error'

type RadioPlayerState = {
  slug: string | null
  clip: RadioClip | null
  status: Status
  position: number
  duration: number | null
  volume: number
  muted: boolean
}

type RadioClockInput = RadioReplayTime & {
  clips: readonly RadioClip[]
  autoplay: RadioAutoplayPreferences
  selectedId: string | null
  favoriteId: string | null
}

const initialMedia = { slug: null, clip: null, status: 'idle', position: 0, duration: null } as const

const MAX_QUEUE_AGE_SECONDS = 15

/** Owns one media element, driven by crossed timestamps from the replay clock. */
export class RadioPlayer {
  private audio: HTMLAudioElement | null = null
  private snapshot: RadioPlayerState = { ...initialMedia, volume: 0.8, muted: false }
  private listeners = new Set<() => void>()
  private queue: RadioClip[] = []
  private lastTime: RadioReplayTime | null = null
  private mode: 'manual' | 'auto' | 'archive' = 'manual'
  private request = 0
  private createAudio: () => HTMLAudioElement

  constructor(createAudio = () => new Audio()) {
    this.createAudio = createAudio
  }

  getSnapshot = () => this.snapshot

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private update(changes: Partial<RadioPlayerState>) {
    this.snapshot = { ...this.snapshot, ...changes }
    for (const listener of this.listeners) listener()
  }

  private getAudio() {
    if (this.audio) return this.audio
    const audio = this.createAudio()
    audio.preload = 'metadata'
    audio.volume = this.snapshot.volume
    audio.muted = this.snapshot.muted
    audio.addEventListener('timeupdate', this.onProgress)
    audio.addEventListener('durationchange', this.onProgress)
    audio.addEventListener('waiting', this.onWaiting)
    audio.addEventListener('playing', this.onPlaying)
    audio.addEventListener('ended', this.onEnded)
    audio.addEventListener('error', this.onError)
    this.audio = audio
    return audio
  }

  private onProgress = () => {
    const audio = this.audio
    if (!audio || !this.snapshot.clip) return
    const duration = Number.isFinite(audio.duration) && audio.duration > 0
      ? audio.duration : this.snapshot.clip.duration_seconds
    if (this.snapshot.position !== audio.currentTime || this.snapshot.duration !== duration) {
      this.update({ position: audio.currentTime, duration })
    }
  }

  private onWaiting = () => {
    if (this.audio && !this.audio.paused && this.snapshot.status === 'playing') this.update({ status: 'loading' })
  }

  private onPlaying = () => {
    if (this.audio && !this.audio.paused && this.snapshot.status === 'loading') this.update({ status: 'playing' })
  }

  private onEnded = () => {
    if (!this.audio?.ended || !this.snapshot.clip) return
    if (this.mode === 'archive') {
      this.request += 1
      this.onProgress()
      this.update({ status: 'ended' })
    } else {
      this.clearMedia()
    }
    this.playNext()
  }

  private onError = () => {
    if (!this.audio?.error || !this.snapshot.clip) return
    this.request += 1
    this.update({ status: 'error' })
  }

  private clearMedia() {
    this.request += 1
    if (this.audio?.hasAttribute('src')) {
      this.audio.pause()
      this.audio.removeAttribute('src')
      this.audio.load()
    }
    if (this.snapshot.clip) this.update(initialMedia)
  }

  private playNext() {
    if ((this.snapshot.clip && this.snapshot.status !== 'ended') || !this.lastTime?.slug) return
    const cutoff = this.lastTime.seconds - MAX_QUEUE_AGE_SECONDS
    this.queue = this.queue.filter((clip) => clip.seconds >= cutoff)
    const next = this.queue.shift()
    if (next) this.start(next, this.lastTime.slug, 'auto')
  }

  private start(clip: RadioClip, slug: string, mode: 'manual' | 'auto' | 'archive') {
    const url = radioAudioUrl(clip)
    if (!url) return
    const replacing = this.snapshot.clip?.id !== clip.id || this.snapshot.slug !== slug ||
      this.snapshot.status === 'error'
    if (replacing) this.clearMedia()
    const audio = this.getAudio()
    const request = ++this.request
    this.mode = mode
    if (replacing) audio.setAttribute('src', url)
    this.update({ slug, clip, status: 'loading', duration: this.snapshot.duration ?? clip.duration_seconds })
    // The element defaults to 1×, so speech stays intelligible as race time advances.
    void audio.play().then(() => {
      if (this.request === request) this.update({ status: 'playing' })
    }).catch((error: unknown) => {
      if (this.request !== request) return
      const browserBlocked = error instanceof DOMException && error.name === 'NotAllowedError'
      this.update({ status: browserBlocked ? 'blocked' : 'error' })
    })
  }

  sync(input: RadioClockInput) {
    const previous = this.lastTime
    const { slug, seconds, playing, speed, seekRevision, hideSpoilers } = input
    this.lastTime = { slug, seconds, playing, speed, seekRevision, hideSpoilers }

    const clipHidden = hideSpoilers && this.snapshot.clip && this.snapshot.clip.seconds > seconds
    if (!slug || (previous && radioClockReset(previous, input)) || clipHidden) {
      this.close()
      return
    }
    if (!playing) {
      this.queue = []
      if (previous?.playing) {
        if (this.mode === 'auto') this.clearMedia()
        else this.pause()
      }
      return
    }
    if (speed > MAX_RADIO_AUTOPLAY_SPEED || !Object.values(input.autoplay).some(Boolean)) {
      this.queue = []
      if (this.mode === 'auto') this.clearMedia()
      return
    }
    const crossed = previous && seconds > previous.seconds ? crossedRadioClips(input.clips, previous, input) : []
    const currentId = this.snapshot.clip?.id
    if (this.queue.length || crossed.length) {
      this.queue = orderRadioQueue(
        [...this.queue, ...crossed].filter((clip) => clip.id !== currentId && seconds - clip.seconds <= MAX_QUEUE_AGE_SECONDS),
        input.autoplay, input.selectedId, input.favoriteId,
      )
    }
    this.playNext()
  }

  play = (clip: RadioClip, slug: string, keepEpisode = false) => {
    this.queue = this.queue.filter((item) => item.id !== clip.id)
    this.start(clip, slug, keepEpisode ? 'archive' : 'manual')
  }

  pause = () => {
    if (this.snapshot.status !== 'playing' && this.snapshot.status !== 'loading') return
    this.request += 1
    if (this.mode === 'auto') this.mode = 'manual'
    this.audio?.pause()
    this.update({ status: 'paused' })
  }

  close = () => {
    this.queue = []
    this.clearMedia()
  }

  seek = (seconds: number) => {
    const audio = this.audio
    if (!audio || !Number.isFinite(seconds) || !Number.isFinite(audio.duration) || audio.duration <= 0) return
    audio.currentTime = Math.max(0, Math.min(audio.duration, seconds))
    this.onProgress()
  }

  setVolume = (value: number) => {
    if (!Number.isFinite(value)) return
    const volume = Math.max(0, Math.min(1, value))
    if (this.audio) this.audio.volume = volume
    this.update({ volume })
  }

  toggleMute = () => {
    const muted = !this.snapshot.muted
    if (this.audio) this.audio.muted = muted
    this.update({ muted })
  }

  dispose = () => {
    this.close()
    this.lastTime = null
    if (!this.audio) return
    this.audio.removeEventListener('timeupdate', this.onProgress)
    this.audio.removeEventListener('durationchange', this.onProgress)
    this.audio.removeEventListener('waiting', this.onWaiting)
    this.audio.removeEventListener('playing', this.onPlaying)
    this.audio.removeEventListener('ended', this.onEnded)
    this.audio.removeEventListener('error', this.onError)
    this.audio = null
  }
}
