/** Editorial copy is tied to immutable events in the locally available replay packs. */
export type RaceMoment = {
  id: string
  title: string
  summary: string
  lap: number | null
  seconds: number
  kind: 'start' | 'pit' | 'finish'
  driverId?: string
  drivers?: [string, string]
}

type StorySources = {
  race_control: { event_id: string; session_time_seconds: number; payload: { message: string } }[]
  pit_markers: { event_id: string; seconds: number; driver_id: string; lap: number }[]
  drivers: { driver_id: string; name: string }[]
}

const monza = {
  'openf1:9912:race_control:20': {
    title: 'The run to Turn 1',
    summary: 'Verstappen and Norris contest the lead into Monza’s opening chicane.',
    drivers: ['1', '4'],
  },
  'openf1:9912:pit_stop:11': {
    title: 'Verstappen goes to hards',
    summary: 'Red Bull calls in the leader. The two McLarens stay out on their opening sets.',
    drivers: ['1', '4'],
  },
  'openf1:9912:pit_stop:14': {
    title: 'Piastri pits first',
    summary: 'McLaren brings in Piastri while Norris stays out for one more lap.',
    drivers: ['4', '81'],
  },
  'openf1:9912:pit_stop:15': {
    title: 'Norris loses time in the pits',
    summary: 'A slow stop puts Norris behind Piastri. McLaren later asks the pair to swap places.',
    drivers: ['4', '81'],
  },
  'openf1:9912:race_control:67': {
    title: 'Verstappen takes the flag',
    summary: 'Verstappen wins at Monza ahead of Norris and Piastri.',
    drivers: ['4', '81'],
  },
} satisfies Record<string, Pick<RaceMoment, 'title' | 'summary' | 'drivers'>>

export function raceMoments(slug: string, sources: StorySources): RaceMoment[] {
  const curated: Record<string, Pick<RaceMoment, 'title' | 'summary' | 'drivers'>> = slug === 'monza-2025' ? monza : {}
  const moments: RaceMoment[] = []
  for (const event of sources.race_control) {
    const start = event.payload.message === 'SESSION STARTED'
    if (!start && event.payload.message !== 'CHEQUERED FLAG') continue
    moments.push({
      id: event.event_id, kind: start ? 'start' : 'finish', lap: start ? 1 : null,
      seconds: event.session_time_seconds,
      ...(curated[event.event_id] ?? {
        title: start ? 'Race start' : 'Chequered flag',
        summary: start ? 'Follow the field from the start.' : 'See the field as the race reaches the flag.',
      }),
    })
  }
  sources.pit_markers.forEach((event) => {
    if (slug === 'monza-2025' && !curated[event.event_id]) return
    const driver = sources.drivers.find(({ driver_id }) => driver_id === event.driver_id)
    if (!driver) return
    moments.push({
      id: event.event_id, kind: 'pit', lap: event.lap, seconds: event.seconds, driverId: driver.driver_id,
      ...(curated[event.event_id] ?? {
        title: `${driver.name} pits`,
        summary: 'Jump to this recorded pit stop.',
      }),
    })
  })
  return moments.sort((a, b) => a.seconds - b.seconds)
}

export function leadIn(moment: RaceMoment, start: number) {
  return Math.max(start, moment.seconds - 15)
}
