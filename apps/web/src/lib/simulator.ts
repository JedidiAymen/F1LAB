import type { RaceMotion } from './motion.ts'

export type Compound = 'SOFT' | 'MEDIUM' | 'HARD' | 'INTERMEDIATE' | 'WET'
export type TyrePlan = { start: Compound; stops: { lap: number; compound: Compound }[] }
export type SimulatorInfo = {
  slug: string
  laps: number
  available_compounds: Compound[]
  pit_loss_s: number
  pit_loss_source: 'measured' | 'learned' | 'assumed'
  dirty_air_s: number
  assumptions: {
    pass_advantage_s: number; safety_car_per_race: number; virtual_safety_car_per_race: number; red_flag_per_race: number
    retirement_per_race: number; penalty_per_car: number; source: 'assumed' | 'learned'
  }
  /** Spread between earlier races, or null when they have not been processed. */
  tyre_evidence: Record<string, { races: number; races_here: number; wear_s_per_lap: number; wear_low: number; wear_high: number }> | null
  compounds: { compound: Compound; pace_s: number; wear_s_per_lap: number; source: 'measured' | 'assumed' }[]
  drivers: { driver_id: string; grid: number; pace_s: number; plan: TyrePlan }[]
  diagnostics: { green_laps: number; residual_s: number }
  limits: string[]
}
export type Scenario = {
  driver_id: string | null
  plan: TyrePlan | null
  grid: number | null
  pace_delta_s: number
  safety_car: 'random' | 'none' | 'fixed'
  safety_car_lap: number | null
  retirements: boolean
  red_flags: boolean
  penalties: boolean
  worlds: number
  seed: number
}
export type Odds = { win: number; podium: number; points_finish: number; expected_position: number; expected_points: number }
export type SimulatedCar = {
  driver_id: string; grid: number; finish: number; retired: boolean; laps_completed: number
  line_seconds: number[]; compounds: Compound[]; pit_laps: number[]; penalty_s: number
}
export type SimulationResult = {
  laps: number
  scenario: Scenario
  drivers: (Odds & { driver_id: string; position_odds: number[] })[]
  featured: { race: SimulatedCar[]; safety_car_laps: number[]; virtual_safety_car_laps: number[]; red_flag_laps: number[] }
  comparison?: { driver_id: string; recorded_plan: Odds; scenario: Odds; points_change: number; points_change_ci95: number }
}
export type SimulatorForm = {
  driverId: string; plan: TyrePlan; grid: number; pace: number
  safetyCar: Scenario['safety_car']; safetyCarLap: number; retirements: boolean; redFlags: boolean; penalties: boolean; seed: number
}
export type StrategyRow = {
  plan: TyrePlan; recorded: boolean; expected_points: number; expected_position: number; win: number; podium: number
  good_day: number; bad_day: number
}
export type StrategyResult = { driver_id: string; searched: number; plans: StrategyRow[] }

export type Caution = 'safety_car' | 'vsc' | 'red'
export const cautionNames: Record<Caution, string> = { safety_car: 'SAFETY CAR', vsc: 'VIRTUAL SC', red: 'RED FLAG' }
export function cautionAt({ featured }: SimulationResult, lap: number): Caution | null {
  if (featured.red_flag_laps.includes(lap)) return 'red'
  if (featured.safety_car_laps.includes(lap)) return 'safety_car'
  return featured.virtual_safety_car_laps.includes(lap) ? 'vsc' : null
}

/** Only real changes are sent, so an untouched driver races their recorded plan. */
export function toScenario(form: SimulatorForm, info: SimulatorInfo): Scenario {
  const recorded = info.drivers.find((driver) => driver.driver_id === form.driverId)
  const plan = { ...form.plan, stops: [...form.plan.stops].sort((a, b) => a.lap - b.lap) }
  return {
    driver_id: form.driverId,
    plan: recorded && JSON.stringify(plan) !== JSON.stringify(recorded.plan) ? plan : null,
    grid: recorded && form.grid !== recorded.grid ? form.grid : null,
    pace_delta_s: form.pace,
    safety_car: form.safetyCar,
    safety_car_lap: form.safetyCar === 'fixed' ? form.safetyCarLap : null,
    retirements: form.retirements,
    red_flags: form.redFlags,
    penalties: form.penalties,
    worlds: 400,
    seed: form.seed,
  }
}

/** First problem with a plan, or null when it can be raced. */
export function planError(plan: TyrePlan, laps: number): string | null {
  const stops = plan.stops.map((stop) => stop.lap)
  if (stops.some((lap) => !Number.isInteger(lap) || lap < 1 || lap >= laps)) return `Stops must be between lap 1 and lap ${laps - 1}.`
  if (new Set(stops).size !== stops.length) return 'Two stops are on the same lap.'
  return null
}

export type Standing = { driverId: string; position: number; lap: number; gap: number | null; compound: Compound | null; out: boolean; inPit: boolean }

/** Running order at a moment of the simulated race. Gaps are taken at each car's last line crossing. */
export function standingsAt(cars: SimulatedCar[], motion: RaceMotion, laps: number, seconds: number): Standing[] {
  const length = motion.track.length_m
  const sample = { s: 0, d: 0, speedMps: 0, accel: 0 }
  const rows = cars.map((car) => {
    const visible = motion.sample(car.driver_id, seconds, sample)
    const crossed = car.line_seconds.filter((time) => time <= seconds).length
    const out = car.retired && !visible
    const finished = !car.retired && crossed === laps
    const distance = visible ? sample.s : crossed * length
    return { car, crossed, out, finished, distance }
  })
  rows.sort((a, b) => Number(a.out) - Number(b.out) || Number(b.finished) - Number(a.finished)
    || (a.finished && b.finished ? a.car.finish - b.car.finish : b.distance - a.distance) || a.car.finish - b.car.finish)
  const leader = rows[0]?.car
  return rows.map(({ car, crossed, out }, index) => {
    const reference = crossed ? leader?.line_seconds[crossed - 1] : undefined
    return {
      driverId: car.driver_id, position: index + 1, lap: Math.min(crossed + 1, laps), out,
      gap: index === 0 || out || reference === undefined ? null : Math.max(0, car.line_seconds[crossed - 1] - reference),
      compound: car.compounds[Math.min(crossed, car.compounds.length - 1)] ?? null,
      inPit: car.pit_laps.some((lap) => Math.abs((car.line_seconds[lap - 1] ?? -99) - seconds) < 14),
    }
  })
}

/** Position of every car after each completed lap, starting with the grid. */
export function lapPositions(cars: SimulatedCar[], laps: number): Record<string, number[]> {
  const result = Object.fromEntries(cars.map((car) => [car.driver_id, [car.grid]]))
  for (let lap = 0; lap < laps; lap++) {
    cars.filter((car) => lap < car.line_seconds.length)
      .sort((a, b) => a.line_seconds[lap] - b.line_seconds[lap] || a.finish - b.finish)
      .forEach((car, index) => result[car.driver_id].push(index + 1))
  }
  return result
}

export function percent(value: number) {
  if (value > 0 && value < .01) return '<1%'
  if (value < 1 && value > .99) return '>99%'
  return `${Math.round(value * 100)}%`
}
