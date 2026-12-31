import { useState, type ReactNode } from 'react'

export type Trace = { id: string; label: string; color: string; dashed?: boolean; points: [number, number][] }

/** Line chart with a crosshair, end labels and a table view. Clicking or arrow keys pick a point on x. */
export function TraceChart({ label, traces, x, y, height = 260, now, marks = [], formatX, formatY, xTicks, yTicks, onPick, children }: {
  label: string; traces: Trace[]; x: [number, number]; y: [number, number]; height?: number; now?: number
  marks?: { x: number; label: string }[]; formatX: (value: number) => string; formatY: (value: number) => string
  xTicks: number[]; yTicks: number[]; onPick?: (x: number) => void; children?: ReactNode
}) {
  const [hover, setHover] = useState<number | null>(null)
  const width = 900, left = 72, right = 58, top = marks.length ? 26 : 12, bottom = 26
  const px = (value: number) => left + (value - x[0]) / (x[1] - x[0]) * (width - left - right)
  const py = (value: number) => top + (y[1] - Math.min(y[1], Math.max(y[0], value))) / (y[1] - y[0]) * (height - top - bottom)
  const nearest = (trace: Trace, at: number) => trace.points.reduce((best, point) => Math.abs(point[0] - at) < Math.abs(best[0] - at) ? point : best, trace.points[0])
  const read = (event: React.MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const value = x[0] + ((event.clientX - box.left) / box.width * width - left) / (width - left - right) * (x[1] - x[0])
    return Math.min(x[1], Math.max(x[0], value))
  }
  const drawn = traces.filter((trace) => trace.points.length)
  // End labels are nudged apart so they never overlap.
  const ends = drawn.map((trace) => ({ trace, y: py(trace.points.at(-1)![1]) })).sort((a, b) => a.y - b.y)
  ends.forEach((end, i) => { if (i) end.y = Math.max(end.y, ends[i - 1].y + 14) })
  const overflow = (ends.at(-1)?.y ?? 0) - (height - bottom)
  if (overflow > 0) ends.forEach((end, i) => { end.y = Math.min(end.y, height - bottom - (ends.length - 1 - i) * 14) })
  // Crowded marks keep their line but share the first label.
  const labelled = new Set<number>()
  let taken = -Infinity
  marks.forEach((mark, i) => { if (px(mark.x) - taken >= 24) { labelled.add(i); taken = px(mark.x) } })
  const at = hover ?? now
  return <figure className="trace">
    <ul className="trace-legend">{drawn.map((trace) => {
      const value = at === undefined ? undefined : nearest(trace, at)
      return <li key={trace.id}><svg width="18" height="4" aria-hidden><line x1="0" x2="18" y1="2" y2="2" stroke={trace.color} strokeWidth="3" strokeDasharray={trace.dashed ? '5 3' : undefined} /></svg>
        {trace.label}{value && <b>{formatY(value[1])}</b>}</li>
    })}{hover !== null && <li className="trace-at">{formatX(hover)}</li>}</ul>
    <div className="trace-scroll"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} style={{ cursor: onPick ? 'pointer' : undefined }}
      onMouseMove={(event) => setHover(read(event))} onMouseLeave={() => setHover(null)} onClick={(event) => onPick?.(read(event))}>
      {yTicks.map((tick) => <g key={tick}><line x1={left} x2={width - right} y1={py(tick)} y2={py(tick)} className={tick === 0 && y[0] < 0 ? 'trace-zero' : 'trace-rule'} /><text x={left - 8} y={py(tick) + 4} textAnchor="end">{formatY(tick)}</text></g>)}
      {xTicks.map((tick) => <text key={tick} x={px(tick)} y={height - 6} textAnchor="middle">{formatX(tick)}</text>)}
      {marks.map((mark, i) => <g key={i}><line x1={px(mark.x)} x2={px(mark.x)} y1={top} y2={height - bottom} className="trace-mark" />
        {labelled.has(i) && <text x={px(mark.x)} y={top - 8} textAnchor="middle">{mark.label}</text>}</g>)}
      {children}
      {drawn.map((trace) => <polyline key={trace.id} points={trace.points.map(([a, b]) => `${px(a).toFixed(1)},${py(b).toFixed(1)}`).join(' ')} fill="none" stroke={trace.color} strokeWidth="2" strokeDasharray={trace.dashed ? '6 4' : undefined} strokeLinejoin="round" />)}
      {now !== undefined && now >= x[0] && now <= x[1] && <line x1={px(now)} x2={px(now)} y1={top} y2={height - bottom} className="trace-now" />}
      {hover !== null && <line x1={px(hover)} x2={px(hover)} y1={top} y2={height - bottom} className="trace-hover" />}
      {at !== undefined && drawn.map((trace) => { const point = nearest(trace, at); return <circle key={trace.id} cx={px(point[0])} cy={py(point[1])} r="4.5" fill={trace.color} stroke="#101016" strokeWidth="2" /> })}
      {drawn.length > 1 && ends.map(({ trace, y: place }) => <text key={trace.id} x={width - right + 8} y={place + 4} className="trace-end">{trace.label}</text>)}
    </svg></div>
  </figure>
}
