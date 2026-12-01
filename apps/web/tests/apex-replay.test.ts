import { test } from 'node:test'
import assert from 'node:assert/strict'
import { closestBattle, positionChanges } from '../src/lib/apex-replay.ts'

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

test('closest battle chooses a same-lap adjacent pair and breaks equal intervals by position', () => {
  const driver = (position: number, interval: number, lap = 15) => ({
    position, lap, interval_ahead_seconds: interval, interval_ahead_text: null, in_pit: false, retired: false,
  })
  const drivers = {
    e: driver(5, 0.1, 14), d: driver(4, 0.6), c: driver(3, 0.6), b: driver(2, 2), a: driver(1, 0),
  }
  assert.deepEqual(closestBattle(drivers, 'green'), { pair: ['b', 'c'], interval: 0.6, position: 2 })
  assert.equal(closestBattle(drivers, 'vsc'), null)
  assert.equal(closestBattle(drivers, 'chequered'), null)
})

test('closest battle excludes inconsistent order, pitting or retired cars, and missing or lapped intervals', () => {
  const front = { position: 2, lap: 15, interval_ahead_seconds: 0, interval_ahead_text: null, in_pit: false, retired: false }
  const rear = { ...front, position: 3, interval_ahead_seconds: 0.7 }
  for (const invalid of [
    { ...rear, position: 4 },
    { ...rear, in_pit: true },
    { ...rear, retired: true },
    { ...rear, interval_ahead_text: '+1 LAP' },
    { ...rear, interval_ahead_seconds: null },
  ]) {
    assert.equal(closestBattle({ front, rear: invalid }, 'running_unknown'), null)
  }
  assert.equal(closestBattle({ front, rear, other: rear }, 'green'), null)
})
