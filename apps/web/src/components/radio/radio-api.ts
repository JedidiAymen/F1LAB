import { z } from 'zod'

const clipSchema = z.object({
  id: z.string().min(1),
  driver_id: z.string().min(1),
  acronym: z.string(),
  driver_name: z.string(),
  team: z.string().nullable(),
  team_color: z.string().nullable(),
  seconds: z.number().finite(),
  observed_at: z.string(),
  duration_seconds: z.number().positive().finite().nullable(),
  recording_url: z.string().nullable(),
  availability: z.enum(['metadata_only', 'missing_reference', 'playable']),
  importance: z.number().min(0).max(100),
  category: z.string(),
  reason: z.string(),
  related_event_id: z.string().nullable(),
  related_seconds: z.number().finite().nullable(),
  lap: z.number().int().positive().nullish(),
  position: z.number().int().positive().nullish(),
  // Optional normalized measurements from an authorized recording.
  waveform: z.array(z.number().min(0).max(1)).min(2).max(256).optional(),
})

const feedSchema = z.object({
  schema_version: z.literal(1),
  slug: z.string(),
  source: z.string(),
  status: z.enum(['available', 'empty', 'unavailable']),
  coverage: z.object({
    published_rows: z.number().int().nonnegative().nullable(),
    duplicates: z.number().int().nonnegative(),
    rejected: z.number().int().nonnegative(),
    drivers: z.number().int().nonnegative(),
    reason: z.string(),
  }),
  events: z.array(clipSchema),
})

export type RadioClip = z.infer<typeof clipSchema>
export type RadioFeed = z.infer<typeof feedSchema>

export async function fetchRadio(slug: string, signal: AbortSignal): Promise<RadioFeed> {
  const response = await fetch(`/api/v1/replay/${encodeURIComponent(slug)}/radio`, { signal })
  if (!response.ok) {
    throw new Error(`Team radio request failed (${response.status}).`)
  }
  const result = feedSchema.safeParse(await response.json())
  if (!result.success || result.data.slug !== slug) {
    throw new Error('Team radio returned an invalid session feed.')
  }
  return result.data
}
