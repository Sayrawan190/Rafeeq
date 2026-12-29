import { useSyncExternalStore } from 'react'

const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
addEventListener('popstate', emit)

export function go(path: string, replace = false) {
  if (path === location.pathname + location.search) return
  history[replace ? 'replaceState' : 'pushState']({ inApp: true }, '', path)
  if (!replace) scrollTo(0, 0)
  emit()
}
/** Back when there is an earlier page of ours, otherwise to a fixed place. */
export const back = (fallback: string) => history.state?.inApp ? history.back() : go(fallback, true)
export const usePath = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => location.pathname)
