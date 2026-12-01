import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RadioClip } from '../src/components/radio/radio-api.ts'
import { RadioPlayer } from '../src/components/radio/radio-player.ts'

class TestAudio extends EventTarget {
  source: string | null = null
  played: (string | null)[] = []
  volume = 1
  muted = false
  duration = 12
  currentTime = 0
  ended = false
  error = null
  shouldBlock = false
  pauseCount = 0
  resolvePlay: (() => void) | undefined
  deferPlay = false

  setAttribute(_name: string, source: string) { this.source = source }
  removeAttribute() { this.source = null }
  hasAttribute() { return this.source != null }
  load() { this.currentTime = 0; this.ended = false }
  pause() { this.pauseCount += 1 }
  play() {
    this.played.push(this.source)
    if (this.shouldBlock) return Promise.reject(new DOMException('Play from a user gesture', 'NotAllowedError'))
    if (this.deferPlay) return new Promise<void>((resolve) => { this.resolvePlay = resolve })
    return Promise.resolve()
  }
  finish() {
    this.ended = true
    this.dispatchEvent(new Event('ended'))
  }
}

const clip = (id: string, seconds: number, driver_id: string, importance = 0): RadioClip => ({
  id, seconds, driver_id, importance, acronym: 'DRV', driver_name: 'Driver', team: null, team_color: null,
  observed_at: '', duration_seconds: null, availability: 'playable', recording_url: `/licensed/${id}.ogg`,
  category: 'unclassified', reason: '', related_event_id: null, related_seconds: null,
})

const clips = [clip('first', 1, '16'), clip('important', 2, '16', 70), clip('favorite', 2, '1')]

function harness() {
  const media = new TestAudio()
  let creations = 0
  const player = new RadioPlayer(() => {
    creations += 1
    return media as unknown as HTMLAudioElement
  })
  const sync = (seconds: number, extras: Partial<Parameters<RadioPlayer['sync']>[0]> = {}) => {
    player.sync({
      slug: 'monza-2025', seconds, playing: true, speed: 1, hideSpoilers: false, seekRevision: 0, clips,
      autoplay: { selected: true, favorite: true, important: true }, favoriteId: '1', selectedId: '16', ...extras,
    })
  }
  return { player, media, sync, creations: () => creations }
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

test('one audio element plays queued clips in priority order without interrupting the current clip', async () => {
  const { player, media, sync, creations } = harness()
  sync(0)
  sync(1)
  sync(2)
  assert.deepEqual(media.played, ['/licensed/first.ogg'])
  await flush()
  assert.equal(player.getSnapshot().status, 'playing')
  media.finish()
  media.finish()
  media.finish()
  assert.deepEqual(media.played, ['/licensed/first.ogg', '/licensed/favorite.ogg', '/licensed/important.ogg'])
  assert.equal(creations(), 1)
  assert.equal(player.getSnapshot().status, 'idle')
  player.dispose()
})

test('seeking clears pending media and ignores stale play resolution; replay pause and speed clear auto', async () => {
  const { player, media, sync } = harness()
  media.deferPlay = true
  sync(0)
  sync(1)
  sync(2)
  assert.equal(player.getSnapshot().status, 'loading')
  sync(10, { seekRevision: 1 })
  media.resolvePlay?.()
  await flush()
  assert.equal(player.getSnapshot().status, 'idle')
  assert.equal(media.source, null)
  assert.deepEqual(media.played, ['/licensed/first.ogg'])
  media.deferPlay = false
  sync(0, { seekRevision: 2 })
  sync(1, { seekRevision: 2 })
  sync(2, { seekRevision: 2, playing: false })
  assert.equal(player.getSnapshot().status, 'idle')
  sync(0, { seekRevision: 3 })
  sync(1, { seekRevision: 3 })
  sync(2, { seekRevision: 3, speed: 4 })
  assert.equal(player.getSnapshot().status, 'idle')
  await flush()
  player.dispose()
})

test('manual playback works when replay is paused; controls and blocked autoplay recover cleanly', async () => {
  const { player, media, sync } = harness()
  media.shouldBlock = true
  sync(0)
  sync(1)
  await flush()
  assert.equal(player.getSnapshot().status, 'blocked')
  media.shouldBlock = false
  sync(1, { playing: false })
  player.play(clips[0], 'monza-2025')
  await flush()
  assert.equal(player.getSnapshot().status, 'playing')
  media.dispatchEvent(new Event('waiting'))
  assert.equal(player.getSnapshot().status, 'loading')
  media.dispatchEvent(new Event('playing'))
  assert.equal(player.getSnapshot().status, 'playing')
  player.seek(5)
  player.setVolume(0.3)
  player.toggleMute()
  assert.equal(player.getSnapshot().position, 5)
  assert.equal(media.volume, 0.3)
  assert.equal(media.muted, true)
  player.pause()
  assert.equal(player.getSnapshot().status, 'paused')
  sync(1, { slug: 'monaco-2025' })
  assert.equal(player.getSnapshot().clip, null)
  assert.equal(media.source, null)
  player.dispose()
})

test('queued clips expire during continuous replay without interrupting current audio', async () => {
  const { player, media, sync } = harness()
  sync(0)
  sync(1)
  sync(2)
  sync(18)
  await flush()
  assert.equal(player.getSnapshot().clip?.id, 'first')
  media.finish()
  assert.deepEqual(media.played, ['/licensed/first.ogg'])
  assert.equal(player.getSnapshot().status, 'idle')
  player.dispose()
})

test('archive listening keeps a finished clip until replay seeks or the user changes the recording', async () => {
  const { player, media, sync } = harness()
  sync(0, { playing: false })
  player.play(clips[0], 'monza-2025', true)
  await flush()
  media.currentTime = media.duration
  media.finish()
  assert.equal(player.getSnapshot().status, 'ended')
  assert.equal(player.getSnapshot().clip?.id, 'first')
  assert.equal(player.getSnapshot().position, media.duration)
  player.play(clips[1], 'monza-2025', true)
  await flush()
  assert.equal(player.getSnapshot().clip?.id, 'important')
  assert.deepEqual(media.played, ['/licensed/first.ogg', '/licensed/important.ogg'])
  sync(10, { playing: false, seekRevision: 1 })
  assert.equal(player.getSnapshot().clip, null)
  assert.equal(media.source, null)
  player.dispose()
})
