import { Component, lazy, Suspense, type ReactNode } from 'react'
import type { Circuit3DProps } from './Circuit3D'
import './Circuit3D.css'

const Scene = lazy(() => import('./Circuit3D').then((module) => ({ default: module.Circuit3D })))

class CircuitBoundary extends Component<{ onUnavailable: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onUnavailable() }
  render() { return this.state.failed ? null : this.props.children }
}

export function Circuit3DLoader(props: Circuit3DProps) {
  return <CircuitBoundary onUnavailable={props.onUnavailable}>
    <Suspense fallback={<p className="circuit3d-loading" role="status">Preparing the 3D circuit…</p>}>
      <Scene {...props} />
    </Suspense>
  </CircuitBoundary>
}
