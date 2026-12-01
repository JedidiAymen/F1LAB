import { useEffect, useState } from 'react'

type Result = {
  driver_number: number
  position: number | null
  number_of_laps: number | null
  points: number
  dnf: boolean
  dns: boolean
  dsq: boolean
}
type Classification = { slug: string; source: string; results: Result[] }

function resultStatus(row: Result) {
  if (row.dsq) return 'Disqualified'
  if (row.dns) return 'Did not start'
  if (row.dnf) return 'Did not finish'
  return row.position == null ? 'Unclassified' : 'Classified'
}

export function RaceClassification({ slug, names }: { slug: string; names: ReadonlyMap<number, string> }) {
  const [result, setResult] = useState<{ slug: string; data?: Classification; failed?: boolean }>()
  useEffect(() => {
    const controller = new AbortController()
    fetch(`/api/v1/replay/${encodeURIComponent(slug)}/classification`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Classification unavailable')
        return response.json()
      })
      .then((data: Classification) => {
        if (data.slug !== slug) throw new Error('Classification session mismatch')
        setResult({ slug, data })
      })
      .catch(() => { if (!controller.signal.aborted) setResult({ slug, failed: true }) })
    return () => controller.abort()
  }, [slug])
  const classification = result?.slug === slug ? result : undefined
  return <section className="paper-section apex-weekend-field" aria-labelledby="race-classification-title">
    <h2 id="race-classification-title">Race classification</h2>
    {!classification && <p role="status">Loading race classification…</p>}
    {classification?.failed && <p role="status">The cached race classification is unavailable.</p>}
    {classification?.data && <>
      <p className="apex-source-note">Recorded race result · {classification.data.source}</p>
      <div className="apex-classification-scroll" role="region" aria-label="Scrollable race classification" tabIndex={0}>
        <table className="apex-classification" aria-label="Recorded race classification">
          <thead><tr><th scope="col">Pos.</th><th scope="col">Driver</th><th scope="col">Laps</th><th scope="col">Points</th><th scope="col">Status</th></tr></thead>
          <tbody>{classification.data.results.map(row => <tr key={row.driver_number}>
            <td>{row.position ?? '—'}</td>
            <th scope="row">{names.get(row.driver_number) ?? `#${row.driver_number}`}</th>
            <td>{row.number_of_laps ?? '—'}</td><td>{row.points}</td><td>{resultStatus(row)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
  </section>
}
