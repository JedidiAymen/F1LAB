import { test } from 'node:test'
import assert from 'node:assert/strict'
import { positionChanges } from '../src/lib/apex-replay.ts'

function frame(seconds: number, positions: Record<string, number | null>) {
  return {
    session_time_seconds: seconds,
    drivers: Object.fromEntries(Object.entries(positions).map(([id, position]) => [id, { position }])),
  }
}

test('timing deltas reflect observed changes during continuous playback', () => {
  assert.deepEqual(
    positionChanges(frame(90, { a: 2, b: 1, c: null }), frame(91, { a: 1, b: 2, c: 3 }), true),
    { a: 1, b: -1 },
  )
})

test('timing deltas suppress seeks, repeat snapshots and discontinuities', () => {
  const before = frame(90, { a: 2 })
  assert.deepEqual(positionChanges(before, frame(91, { a: 1 }), false), {})
  assert.deepEqual(positionChanges(before, frame(90, { a: 1 }), true), {})
  assert.deepEqual(positionChanges(before, frame(85, { a: 1 }), true), {})
  assert.deepEqual(positionChanges(before, frame(95, { a: 1 }), true), {})
})
