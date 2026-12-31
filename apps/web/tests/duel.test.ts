import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cornerTable, duelTrace, lapTime, lapWindows, sections } from '../src/lib/duel.ts'
import { RaceMotion } from '../src/lib/motion.ts'
import { contenders, swings } from '../src/lib/win-odds.ts'
import { highlights, isKnown, raceMoments } from '../src/lib/race-story.ts'

const length = 2 * Math.PI * 300, rate = 4, count = 400
const line = Array.from({ length: 200 }, (_, i) => [300 * Math.cos(i / 100 * Math.PI), 300 * Math.sin(i / 100 * Math.PI), 0] as [number, number, number])
const track = { length_m: length, official_length_m: null, elevation_range_m: 0, origin_provider_m: [0, 0, 0] as [number, number, number], line_xyz: line, pit_lane_sd: [] }
const steady = (speed: number) => ({ active: [0, 99] as [number, number], distance: Float64Array.from({ length: count }, (_, i) => i / rate * speed), lateral: new Float32Array(count) })
const motion = new RaceMotion({ schema_version: 1, slug: 'x', rate_hz: rate, samples: count, race_start_seconds: 0, track, drivers: [] },
  new Map([['1', steady(60)], ['2', steady(50)]]))
const lap = (speed: number, number: number) => ({ lap: number, end: number * length / speed, seconds: length / speed })

test('only laps that match official timing are offered', () => {
  const windows = lapWindows(motion, '1', [lap(60, 1), lap(60, 2), { lap: 3, end: 85, seconds: 20 }])
  assert.deepEqual(windows.map((row) => [row.lap, row.turn]), [[2, 2]])
  // An extra formation lap shifts the lap number but not the match.
  assert.deepEqual(lapWindows(motion, '1', [{ ...lap(60, 2), lap: 5 }]).map((row) => [row.lap, row.turn]), [[5, 2]])
})

test('two laps start level and end apart by the lap time difference', () => {
  const windows = [lapWindows(motion, '1', [lap(60, 2)])[0], lapWindows(motion, '2', [lap(50, 2)])[0]] as [ReturnType<typeof lapWindows>[0], ReturnType<typeof lapWindows>[0]]
  const pair = [{ driverId: '1', lap: 2 }, { driverId: '2', lap: 2 }] as [{ driverId: string; lap: number }, { driverId: string; lap: number }]
  const rows = duelTrace(motion, pair, windows)
  assert.ok(Math.abs(rows[0].gap) < .01)
  assert.ok(Math.abs(rows.at(-1)!.gap - (length / 50 - length / 60)) < .01)
  assert.ok(Math.abs(rows[10].speeds[0] - 216) < 1)
  const together = motion.together(windows.map((window, i) => ({ id: 'ab'[i], driverId: pair[i].driverId, ...window })))
  const sample = { s: 0, d: 0, speedMps: 0, accel: 0 }
  assert.ok(together.sample('a', 0, sample) && Math.abs(sample.s) < .5 && Math.abs(sample.accel) < .1)
  assert.equal(together.sample('a', windows[0].seconds + 1, sample), false)
  assert.ok(cornerTable(motion, rows).every((corner) => corner.gap > 0))
})

test('lap times keep their leading zero', () => {
  assert.equal(lapTime(65.04), '1:05.040')
  assert.equal(lapTime(80.9, 1), '1:20.9')
})

test('win odds pick real contenders and separate swings', () => {
  const laps = [[.5, .5], [.5, .5], [.9, .1], [.95, .05], [.94, .06], [.2, .8]].map(([a, b], i) => ({ lap: i + 8, seconds: i * 90, win: { a, b, c: .01 }, podium: {} }))
  assert.deepEqual(contenders(laps), ['a', 'b'])
  assert.deepEqual(swings(laps).map((swing) => swing.lap), [10, 13])
})

test('detected moments stay hidden until they are known, and a restart is not a second start', () => {
  const control = (id: string, seconds: number, message: string) => ({ event_id: id, session_time_seconds: seconds, payload: { message } })
  const moments = raceMoments('monaco-2023', {
    race_control: [control('s', 0, 'SESSION STARTED'), control('r', 500, 'SESSION STARTED'), control('f', 900, 'CHEQUERED FLAG')],
    pit_markers: [{ event_id: 'p', seconds: 300, driver_id: '1', lap: 4 }], drivers: [{ driver_id: '1', name: 'A' }],
    story: [{ id: 'u', kind: 'undercut', lap: 4, seconds: 290, known_seconds: 480, title: 'A undercuts B', summary: '', drivers: ['1', '2'] },
      { id: 'w', kind: 'finish', lap: 9, seconds: 880, known_seconds: 900, title: 'A wins', summary: '', drivers: ['1', '2'] }],
  })
  assert.deepEqual(moments.map((moment) => moment.id), ['s', 'story:u', 'p', 'f'])
  assert.equal(moments.at(-1)!.title, 'A wins')
  assert.deepEqual(highlights(moments).map((moment) => moment.id), ['s', 'story:u', 'f'])
  assert.equal(isKnown(moments[1], 300), false)
  assert.equal(isKnown(moments[1], 480), true)
})

test('track sections add up to the final gap and name the quicker lap', () => {
  const rows = Array.from({ length: 11 }, (_, i) => ({ s: i * 100, gap: i <= 5 ? i * .1 : .5 - (i - 5) * .02, speeds: [200, 200] as [number, number] }))
  const parts = sections(rows, 4)
  assert.ok(Math.abs(parts.reduce((sum, part) => sum + part.gained, 0) - rows.at(-1)!.gap) < 1e-9)
  assert.deepEqual(parts.map((part) => part.winner), [0, 0, 1, 1])
  assert.equal(sections(rows.map((row) => ({ ...row, gap: 0 })), 4)[0].winner, null)
})
