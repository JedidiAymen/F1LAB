import type { Compound } from './simulator.ts'

export type Driver = { driver_id: string; number: number; acronym: string; name: string; team: string; team_color: string }

export const tint = (driver?: Pick<Driver, 'team_color'>) => /^[0-9a-f]{6}$/i.test(driver?.team_color ?? '') ? `#${driver!.team_color}` : '#8a8a99'
export const title = (compound: Compound) => compound[0] + compound.slice(1).toLowerCase()

/** GET, or POST when a body is given. The server's own explanation becomes the error message. */
export async function request<T>(url: string, signal?: AbortSignal, body?: unknown): Promise<T> {
  const response = await fetch(url, body ? { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { signal })
  if (!response.ok) {
    const detail = await response.json().then((data) => data.detail, () => null)
    throw new Error(typeof detail === 'string' ? detail : 'This is unavailable right now.')
  }
  return response.json()
}
