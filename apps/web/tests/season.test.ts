import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placeAt, podiumScore, properName, standings, type Season } from '../src/lib/season.ts'

const row = (number: number, position: number, points: number, status = 'finished') => ({ number, team: number < 3 ? 'A' : 'B', position, status, grid: position, points, rating: 7 })
const race = (round: number, results: ReturnType<typeof row>[], sprint: { number: number; team: string; points: number }[] | null = null) =>
  ({ key: round, round, name: `R${round} Grand Prix`, circuit: '', country: '', date: '', laps: 50, replay: null, results, sprint })
const season: Season = { year: 2025, drivers: [], missing: [], races: [
  race(1, [row(1, 1, 25), row(3, 2, 18), row(2, 3, 15)]),
  race(2, [row(3, 1, 25), row(1, 2, 18), row(2, 3, 0, 'dsq')], [{ number: 2, team: 'A', points: 8 }]),
] }

test('real points include sprints and other systems use finishing places', () => {
  assert.deepEqual(standings(season, 2).map((r) => [r.id, r.points]), [['1', 43], ['3', 43], ['2', 23]])
  assert.equal(standings(season, 2, 'real', 'teams')[0].points, 66)
  assert.deepEqual(standings(season, 2, 'wins').map((r) => r.points), [1, 1, 0])
  assert.equal(standings(season, 2, '1991').at(-1)!.points, 4)
})

test('everyone is listed before the first race, and ties go to more wins', () => {
  assert.equal(standings(season, 0).length, 3)
  const tied: Season = { ...season, races: [race(1, [row(1, 2, 10), row(3, 1, 10)])] }
  assert.equal(standings(tied, 1)[0].id, '3')
})

test('places glide between laps and end at retirement', () => {
  assert.equal(placeAt([2, 4, null], 1, 0), 1)
  assert.equal(placeAt([2, 4, null], 1, 1.5), 3)
  assert.equal(placeAt([2, 4, null], 1, 2), 4)
  assert.equal(placeAt([2, 4, null], 1, 2.5), null)
  assert.equal(placeAt([2, 4], 1, 2), 4)
})

test('the podium game scores places and names', () => {
  assert.equal(podiumScore(['1', '2', '3'], ['1', '2', '3']), 30)
  assert.equal(podiumScore(['2', '1', '9'], ['1', '2', '3']), 8)
  assert.equal(properName('Max VERSTAPPEN'), 'Max Verstappen')
})
