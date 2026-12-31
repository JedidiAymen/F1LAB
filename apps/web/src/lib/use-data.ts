import { useEffect, useState } from 'react'
import { request } from './lab'

/** Loads one address. Undefined until it answers, and again as soon as the address changes. */
export function useData<T>(url?: string) {
  const [state, setState] = useState<{ url: string; data?: T; error?: string }>()
  useEffect(() => {
    if (!url) return
    const controller = new AbortController()
    request<T>(url, controller.signal).then((data) => setState({ url, data }))
      .catch((reason: Error) => { if (!controller.signal.aborted) setState({ url, error: reason.message }) })
    return () => controller.abort()
  }, [url])
  return state?.url === url ? state : undefined
}
