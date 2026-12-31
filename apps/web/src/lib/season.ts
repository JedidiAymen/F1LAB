export type Person = { number: number; acronym: string; name: string; team: string; color: string }
export type SeasonResult = { number: number; team: string; position: number; status: string; grid: number | null; points: number; rating: number | null }
export type SeasonRace = {
  key: number; round: number; name: string; circuit: string; country: string; date: string; laps: number; replay: string | null; points_filled?: boolean
  results: SeasonResult[]; sprint: { number: number; team: string; points: number }[] | null
}
export type Season = { year: number; drivers: Person[]; races: SeasonRace[]; missing: string[] }
export type SeasonIndex = { year: number; races: Pick<SeasonRace, 'key' | 'round' | 'name' | 'circuit' | 'country' | 'date' | 'replay'>[] }[]
export type Stint = { from: number; to: number; compound: string; age: number }
export type ReportRow = Person & SeasonResult & {
  official_position: number | null; laps: number; stops: number; best_lap: number | null; best_lap_number: number | null
  pace_pct: number | null; parts: Record<string, number>
}
export type Report = {
  key: number; year: number; name: string; circuit: string; country: string; date: string; laps: number; replay: string | null
  results: ReportRow[]; order: Record<string, (number | null)[]>; gap: Record<string, (number | null)[]>; stints: Record<string, Stint[]>
  rating_parts: Record<string, string>
  facts: { lead_changes: number; laps_led: [number, number][]; fastest_lap: number | null; climber: number | null; best_rated: number | null
    safety_car: number; virtual_safety_car: number; red_flag: number; penalty: number }
}

/** Points by finishing place. `null` keeps the points that were really awarded, sprints included. */
export const systems = {
  real: { name: 'Real points', table: null },
  modern: { name: 'No sprints or bonus points', table: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1] },
  '2003': { name: '2003 to 2009 (10-8-6)', table: [10, 8, 6, 5, 4, 3, 2, 1] },
  '1991': { name: '1991 to 2002 (10-6-4)', table: [10, 6, 4, 3, 2, 1] },
  wins: { name: 'Wins only', table: [1] },
} as const
export type System = keyof typeof systems
export type Standing = { id: string; points: number; places: number[]; ratings: number[] }

/** Table after a number of rounds. Ties are split by most wins, then most second places, and so on. */
export function standings(season: Season, rounds: number, system: System = 'real', by: 'drivers' | 'teams' = 'drivers'): Standing[] {
  const table = new Map<string, Standing>()
  const entry = (row: { number: number; team: string }) => {
    const id = by === 'teams' ? row.team : String(row.number)
    if (!table.has(id)) table.set(id, { id, points: 0, places: [], ratings: [] })
    return table.get(id)!
  }
  // Everyone is listed from round 0, so nobody pops in halfway through an animation.
  for (const race of season.races) race.results.forEach(entry)
  for (const race of season.races.slice(0, rounds)) {
    for (const row of race.results) {
      const line = entry(row), points = systems[system].table
      line.points += points ? row.status === 'finished' ? points[row.position - 1] ?? 0 : 0 : row.points
      if (row.status === 'finished') line.places[row.position] = (line.places[row.position] ?? 0) + 1
      if (row.rating !== null) line.ratings.push(row.rating)
    }
    if (system === 'real') for (const row of race.sprint ?? []) entry(row).points += row.points
  }
  return [...table.values()].sort((a, b) => {
    if (a.points !== b.points) return b.points - a.points
    for (let place = 1; place <= 22; place++) {
      const extra = (b.places[place] ?? 0) - (a.places[place] ?? 0)
      if (extra) return extra
    }
    return 0
  })
}

/** Place between two laps, eased so cars glide past each other instead of jumping. */
export function placeAt(places: (number | null)[], grid: number | null, lap: number): number | null {
  const at = (index: number) => index === 0 ? grid ?? places[0] : places[index - 1] ?? null
  const low = Math.floor(lap), from = at(low), to = at(Math.min(places.length, low + 1))
  if (from === null) return null
  if (to === null) return low === lap ? from : null
  const t = lap - low, eased = t * t * (3 - 2 * t)
  return from + (to - from) * eased
}

export const short = (name: string) => name.replace(/ Grand Prix$/, ' GP')
/** "Max VERSTAPPEN" to "Max Verstappen". */
export const properName = (name: string) => name.replace(/\p{Lu}{2,}/gu, (word) => word[0] + word.slice(1).toLowerCase())

/** Podium game: 10 for the right step, 4 for a driver who stood on another one. */
export function podiumScore(picks: string[], podium: string[]): number {
  return picks.reduce((sum, id, i) => sum + (podium[i] === id ? 10 : podium.includes(id) ? 4 : 0), 0)
}
