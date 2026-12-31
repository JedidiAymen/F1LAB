import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lapPositions, percent, planError, standingsAt, toScenario, type SimulatedCar, type SimulatorInfo } from '../src/lib/simulator.ts'
import type { RaceMotion } from '../src/lib/motion.ts'

const car = (driver_id: string, finish: number, line_seconds: number[], retired = false): SimulatedCar =>
  ({ driver_id, grid: finish, finish, retired, laps_completed: line_seconds.length, line_seconds, compounds: line_seconds.map(() => 'HARD'), pit_laps: [], penalty_s: 0 })

test('unchanged drivers race their recorded plan and stops are sent in order', () => {
  const plan = { start: 'MEDIUM' as const, stops: [{ lap: 20, compound: 'HARD' as const }] }
  const info = { drivers: [{ driver_id: '4', grid: 2, pace_s: 0, plan }] } as SimulatorInfo
  const form = { driverId: '4', plan, grid: 2, pace: 0, safetyCar: 'random' as const, safetyCarLap: 9, retirements: true, redFlags: true, penalties: true, seed: 1 }
  const same = toScenario(form, info)
  assert.equal(same.plan, null)
  assert.equal(same.grid, null)
  assert.equal(same.safety_car_lap, null)
  const edited = toScenario({ ...form, grid: 5, plan: { ...plan, stops: [{ lap: 30, compound: 'HARD' }, { lap: 10, compound: 'HARD' }] } }, info)
  assert.deepEqual(edited.plan?.stops.map((stop) => stop.lap), [10, 30])
  assert.equal(edited.grid, 5)
})

test('impossible plans are explained', () => {
  assert.equal(planError({ start: 'HARD', stops: [{ lap: 5, compound: 'HARD' }] }, 50), null)
  assert.match(planError({ start: 'HARD', stops: [{ lap: 50, compound: 'HARD' }] }, 50)!, /between/)
  assert.match(planError({ start: 'HARD', stops: [{ lap: 5, compound: 'HARD' }, { lap: 5, compound: 'SOFT' }] }, 50)!, /same lap/)
})

test('running order follows distance, then the result, with retirements last', () => {
  const distance: Record<string, number | null> = { a: 150, b: 190, c: null }
  const motion = { track: { length_m: 100 }, sample: (id: string, _: number, out: { s: number }) => {
    if (distance[id] === null) return false
    out.s = distance[id]!
    return true
  } } as unknown as RaceMotion
  const cars = [car('a', 1, [82, 160]), car('b', 2, [80, 162]), car('c', 3, [81], true)]
  const running = standingsAt(cars, motion, 2, 120)
  assert.deepEqual(running.map((row) => row.driverId), ['b', 'a', 'c'])
  assert.equal(running[1].gap, 2)
  assert.equal(running[2].out, true)
  assert.deepEqual(standingsAt(cars, motion, 2, 170).map((row) => row.driverId), ['a', 'b', 'c'])
})

test('lap chart starts on the grid and stops at retirement', () => {
  const chart = lapPositions([car('a', 1, [82, 160]), car('b', 2, [80, 162]), car('c', 3, [81], true)], 2)
  assert.deepEqual(chart, { a: [1, 3, 1], b: [2, 1, 2], c: [3, 2] })
})

test('small odds are not rounded to impossible or certain', () => {
  assert.deepEqual([0, .004, .5, .997, 1].map(percent), ['0%', '<1%', '50%', '>99%', '100%'])
})
