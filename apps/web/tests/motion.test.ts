import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeMotion, TrackPath, type CarSample } from '../src/lib/motion.ts'

const circle = Array.from({ length: 200 }, (_, i) => {
  const angle = i / 200 * Math.PI * 2
  return [100 * Math.cos(angle), 100 * Math.sin(angle), 0] as [number, number, number]
})
const track = { length_m: 2 * Math.PI * 100, official_length_m: null, elevation_range_m: 0,
  origin_provider_m: [0, 0, 0] as [number, number, number], line_xyz: circle, pit_lane_sd: [] }

function artifact(steps: number[], active: [number, number] | null = [0, 10]) {
  let json = JSON.stringify({ schema_version: 1, slug: 'test', rate_hz: 4, samples: steps.length, race_start_seconds: 0, track,
    drivers: [{ driver_id: '1', start_m: 5, active }] })
  json = json.padEnd(Math.ceil(json.length / 4) * 4)
  const buffer = new ArrayBuffer(8 + json.length + steps.length * 4)
  new Uint8Array(buffer).set(new TextEncoder().encode('F1MO'))
  new DataView(buffer).setUint32(4, json.length, true)
  new Uint8Array(buffer).set(new TextEncoder().encode(json), 8)
  new Int16Array(buffer, 8 + json.length).set([...steps, ...steps.map(() => 150)])
  return buffer
}
const blank = (): CarSample => ({ s: 0, d: 0, speedMps: 0, accel: 0 })

test('constant speed interpolates exactly at any frame time', () => {
  const motion = decodeMotion(artifact([0, 2000, 2000, 2000, 2000, 2000]))
  const car = blank()
  assert.ok(motion.sample('1', .6, car))
  assert.ok(Math.abs(car.s - (5 + 80 * .6)) < 1e-6)
  assert.ok(Math.abs(car.speedMps - 80) < 1e-6)
  assert.equal(car.d, 1.5)
})

test('a stopping car never moves backwards or overshoots', () => {
  const motion = decodeMotion(artifact([0, 1000, 700, 200, 0, 0, 0, 400, 900]))
  const car = blank()
  let previous = -Infinity
  for (let t = 0; t <= 2; t += .01) {
    motion.sample('1', t, car)
    assert.ok(car.s >= previous - 1e-9)
    previous = car.s
  }
})

test('missing coverage and malformed data are explicit', () => {
  assert.equal(decodeMotion(artifact([0, 1, 1], null)).sample('1', 0, blank()), false)
  assert.equal(decodeMotion(artifact([0, 1, 1])).sample('1', 11, blank()), false)
  assert.equal(decodeMotion(artifact([0, 1, 1])).sample('2', 0, blank()), false)
  assert.throws(() => decodeMotion(new ArrayBuffer(16)), /Not a motion/)
  assert.throws(() => decodeMotion(artifact([0, 1, 1]).slice(0, -2)), /truncated/)
})

test('track poses wrap at the line and offset to the left of travel', () => {
  const path = new TrackPath(track)
  const pose = { x: 0, y: 0, z: 0, tx: 0, ty: 0, slope: 0 }
  path.at(track.length_m, 5, pose)
  assert.ok(Math.abs(pose.x - 95) < .01 && Math.abs(pose.y) < .01)
  assert.ok(Math.abs(pose.ty - 1) < .001)
  assert.ok(Math.abs(path.curvature(50) - .01) < .0005)
})
