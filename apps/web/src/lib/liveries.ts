/** Colour schemes only. Team names identify historical entries; no logos or sponsor marks are reproduced. */
export type Livery = { base: string; second: string; accent: string; wing: string; number: string }

const schemes: [RegExp, Livery, number?][] = [
  [/mclaren/i, { base: '#ff7a00', second: '#17181b', accent: '#41c7f4', wing: '#17181b', number: '#ffffff' }],
  [/ferrari/i, { base: '#d40a1c', second: '#8d0612', accent: '#f4f4f4', wing: '#d40a1c', number: '#ffffff' }],
  [/red bull/i, { base: '#101c3f', second: '#0a1128', accent: '#e0213f', wing: '#101c3f', number: '#ffcb1f' }],
  [/mercedes/i, { base: '#b9c0c4', second: '#0c0d0f', accent: '#00d7b6', wing: '#0c0d0f', number: '#00d7b6' }],
  [/aston/i, { base: '#005c50', second: '#00332d', accent: '#cedc00', wing: '#005c50', number: '#ffffff' }],
  [/alpine/i, { base: '#0a5bd8', second: '#101317', accent: '#ff7eb8', wing: '#ff7eb8', number: '#ffffff' }],
  [/williams/i, { base: '#0b3fae', second: '#061a4a', accent: '#64c4ff', wing: '#0b3fae', number: '#ffffff' }],
  [/alphatauri/i, { base: '#1d3148', second: '#f2f4f5', accent: '#e0213f', wing: '#f2f4f5', number: '#ffffff' }],
  [/racing bulls/i, { base: '#f1f3f6', second: '#1b3fd0', accent: '#e0213f', wing: '#1b3fd0', number: '#1b3fd0' }, 2025],
  [/\brb\b|racing bulls/i, { base: '#1b3fd0', second: '#f1f3f6', accent: '#e0213f', wing: '#1b3fd0', number: '#ffffff' }],
  [/haas/i, { base: '#eceef0', second: '#15161a', accent: '#e6002b', wing: '#15161a', number: '#e6002b' }],
  [/alfa romeo/i, { base: '#98101f', second: '#111215', accent: '#f0f0f0', wing: '#111215', number: '#ffffff' }],
  [/sauber/i, { base: '#121417', second: '#00d816', accent: '#00d816', wing: '#00d816', number: '#00e81a' }],
]

export function liveryFor(team: string, teamColor: string, season = 0): Livery {
  const found = schemes.find(([name, , from]) => name.test(team) && season >= (from ?? 0))
  if (found) return found[1]
  const base = /^[a-f\d]{6}$/i.test(teamColor) ? `#${teamColor}` : '#8d979f'
  return { base, second: '#15161a', accent: '#f1f3f5', wing: base, number: '#ffffff' }
}

export const compoundColors: Record<string, string> = {
  SOFT: '#ff2d35', MEDIUM: '#ffd21f', HARD: '#f3f4f5', INTERMEDIATE: '#3fbf4a', WET: '#1f7bff',
}
