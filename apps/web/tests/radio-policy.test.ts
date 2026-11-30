import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RadioClip } from '../src/components/radio/radio-api.ts'
import {
  clusterRadio, crossedRadioClips, defaultRadioFilters, filterRadio, orderRadioQueue, radioAudioUrl,
  visibleRadioClips, type RadioReplayTime,
} from '../src/components/radio/radio-policy.ts'

const clip = (id: string, seconds: number, extras: Partial<RadioClip> = {}): RadioClip => ({
  id, seconds, driver_id: '16', acronym: 'LEC', driver_name: 'Charles Leclerc', team: 'Ferrari', team_color: 'F00000',
  observed_at: '2025-09-07T13:00:00Z', duration_seconds: null, recording_url: null,
  availability: 'metadata_only', importance: 0, category: 'unclassified', reason: '',
  related_event_id: null, related_seconds: null, ...extras,
})

const playable = (id: string, seconds: number, extras: Partial<RadioClip> = {}) =>
  clip(id, seconds, { availability: 'playable', recording_url: '/licensed/test.ogg', ...extras })

const time = (seconds: number, extras: Partial<RadioReplayTime> = {}): RadioReplayTime => ({
  slug: 'monza-2025', seconds, playing: true, speed: 1, seekRevision: 0, hideSpoilers: false, ...extras,
})

test('audio URLs require explicit playback permission and a safe URL', () => {
  assert.equal(radioAudioUrl(clip('meta', 1, { recording_url: 'https://example.com/clip.ogg' })), null)
  assert.equal(radioAudioUrl(playable('local', 1)), '/licensed/test.ogg')
  assert.equal(radioAudioUrl(playable('remote', 1, { recording_url: 'https://example.com/radio.ogg' })), 'https://example.com/radio.ogg')
  for (const recording_url of ['javascript:alert(1)', '//example.com/clip.ogg', '/\\example.com/clip.ogg', 'http://example.com/audio', 'https://user@example.com/radio.ogg', 'null']) {
    assert.equal(radioAudioUrl(playable('invalid', 1, { recording_url })), null)
  }
})

test('autoplay takes only authorized, eligible clips and sorts favorite, importance, time and ID', () => {
  const clips = [
    playable('high-later', 12, { importance: 90 }),
    playable('high-b', 10, { importance: 90 }),
    playable('high-a', 10, { importance: 90 }),
    playable('high-a', 11, { importance: 90 }),
    playable('favorite', 14, { driver_id: '1' }),
    playable('selected', 8),
    playable('other', 9, { driver_id: '55' }),
    clip('meta', 7, { importance: 100, driver_id: '1' }),
  ]
  assert.deepEqual(orderRadioQueue(clips, { important: true, favorite: true, selected: true }, '16', '1')
    .map((item) => item.id), ['favorite', 'high-a', 'high-b', 'high-later', 'selected'])
  assert.deepEqual(orderRadioQueue(clips, { important: false, favorite: true, selected: false }, '16', '1')
    .map((item) => item.id), ['favorite'])
})

test('natural replay advancement sees (previous, current] without replaying seek or high-speed intervals', () => {
  const clips = [clip('before', 8), clip('during', 10), clip('after', 12)]
  assert.deepEqual(crossedRadioClips(clips, time(8), time(10)).map((item) => item.id), ['during'])
  assert.deepEqual(crossedRadioClips(clips, time(8), time(10, { speed: 2 })).map((item) => item.id), ['during'])
  assert.deepEqual(crossedRadioClips(clips, time(8), time(10, { speed: 4 })), [])
  assert.deepEqual(crossedRadioClips(clips, time(8, { speed: 4 }), time(10)), [])
  assert.deepEqual(crossedRadioClips(clips, time(8), time(10, { seekRevision: 1 })), [])
  assert.deepEqual(crossedRadioClips(clips, time(12), time(10)), [])
  assert.deepEqual(crossedRadioClips(clips, time(8), time(10, { playing: false })), [])
  assert.deepEqual(crossedRadioClips(clips, time(8, { playing: false }), time(10)), [])
  assert.deepEqual(crossedRadioClips(clips, time(8), time(10, { slug: 'monaco-2025' })), [])
})

test('spoiler cutoff retains negative-time metadata and hides future events and derived context', () => {
  const clips = [
    clip('before-origin', -10), clip('now', 3, { category: 'pit stop', importance: 70, related_event_id: 'pit', related_seconds: 4 }),
    clip('future', 4),
  ]
  assert.deepEqual(visibleRadioClips(clips, 3).map((item) => [item.id, item.category, item.importance, item.related_event_id]), [
    ['before-origin', 'unclassified', 0, null], ['now', 'unclassified', 0, null],
  ])
  assert.deepEqual(visibleRadioClips(clips, 4).map((item) => item.id), ['before-origin', 'now', 'future'])
  assert.equal(visibleRadioClips(clips, Infinity), clips)
})

test('filters combine following, metadata search and contextual importance', () => {
  const clips = [
    clip('routine', -1),
    clip('pit', 9, { importance: 60, category: 'pit stop', reason: 'Near a same-driver pit stop' }),
    clip('rain', 10, { driver_id: '55', acronym: 'SAI', driver_name: 'Carlos Sainz', team: 'Williams', importance: 70, category: 'rain change' }),
  ]
  assert.deepEqual(filterRadio(clips, { ...defaultRadioFilters, mode: 'driver' }, '16').map((item) => item.id), ['routine', 'pit'])
  assert.deepEqual(filterRadio(clips, {
    ...defaultRadioFilters, driver: '16', team: 'Ferrari', importance: 'important', category: 'pit stop', search: ' Charles DRIVER ',
  }, null).map((item) => item.id), ['pit'])
  assert.deepEqual(filterRadio(clips, { ...defaultRadioFilters, mode: 'important', importance: 'routine' }, null), [])
  assert.deepEqual(filterRadio(clips, { ...defaultRadioFilters, mode: 'important', importanceThreshold: 95 }, null), [])
})

test('timeline clusters only markers within the window and separates them when zoomed', () => {
  const clips = [clip('c', 17), clip('b', 16), clip('a', 10), clip('negative', -1), clip('late', 130)]
  assert.deepEqual(clusterRadio(clips, 0, 100, 280).map((group) => group.clips.map((item) => item.id)), [['a', 'b', 'c']])
  assert.deepEqual(clusterRadio(clips, 0, 20, 280).map((group) => group.clips.map((item) => item.id)), [['a'], ['b', 'c']])
  assert.deepEqual(clusterRadio(clips, 10, 10, 280), [])
})
