import { lazy, Suspense } from 'react'
import type { Circuit3DProps } from './Circuit3D'
import './Circuit3D.css'

const Scene = lazy(() => import('./Circuit3D').then((module) => ({ default: module.Circuit3D })))

export function Circuit3DLoader(props: Circuit3DProps) {
  return <Suspense fallback={<p role="status">Preparing the 3D circuit…</p>}><Scene {...props} /></Suspense>
}
