type StoryKind = 'lead' | 'undercut' | 'battle' | 'caution' | 'climb' | 'fastest'
/** Editorial copy is tied to immutable events in the locally available replay packs. */
export type RaceMoment = {
  id: string
  title: string
  summary: string
  lap: number | null
  seconds: number
  kind: 'start' | 'pit' | 'finish' | StoryKind
  /** When the summary stops being a spoiler. */
  knownAt?: number
  driverId?: string
  drivers?: [string, string]
}

type StorySources = {
  race_control: { event_id: string; session_time_seconds: number; payload: { message: string } }[]
  pit_markers: { event_id: string; seconds: number; driver_id: string; lap: number }[]
  drivers: { driver_id: string; name: string }[]
  /** Moments the backend detected in the recorded race. */
  story?: { id: string; kind: StoryKind | 'finish'; lap: number; seconds: number; known_seconds: number; title: string; summary: string; drivers: string[] }[]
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
    // A restart after a red flag repeats this message.
    if (start && moments.some((moment) => moment.kind === 'start')) continue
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
  for (const found of sources.story ?? []) {
    const flag = moments.find((moment) => moment.kind === 'finish')
    if (found.kind === 'finish') {
      if (flag && !curated[flag.id]) { flag.title = found.title; flag.summary = found.summary }
      continue
    }
    // Written copy wins over a detected version of the same moment.
    if (moments.some((moment) => curated[moment.id] && Math.abs(moment.seconds - found.seconds) < 60
      && found.drivers.some((id) => moment.drivers?.includes(id)))) continue
    moments.push({
      id: `story:${found.id}`, kind: found.kind, lap: found.lap, seconds: found.seconds, knownAt: found.known_seconds,
      title: found.title, summary: found.summary, driverId: found.drivers[0],
      drivers: found.drivers.length > 1 ? [found.drivers[0], found.drivers[1]] : undefined,
    })
  }
  return moments.sort((a, b) => a.seconds - b.seconds)
}

/** The moments worth reading. Routine stops stay on the timeline only. */
export function highlights(moments: RaceMoment[]) {
  const detected = moments.some((moment) => moment.id.startsWith('story:'))
  return detected ? moments.filter((moment) => moment.kind !== 'pit' || moment.drivers) : moments
}

export const isKnown = (moment: RaceMoment, seconds: number) => (moment.knownAt ?? moment.seconds) <= seconds

export function leadIn(moment: RaceMoment, start: number) {
  return Math.max(start, moment.seconds - 15)
}
