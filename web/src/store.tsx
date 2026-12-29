import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, type State } from './api'
import { derive, isoDay } from './lib'

/** Opens the sheet that adds a task, from a day or a surah. */
export interface Adding { date?: string; surah?: number }
export interface Store {
  state: State
  d: ReturnType<typeof derive>
  /** Sends a change and shows the server's answer. Resolves to false when it failed. `now`: without waiting its turn, for when the app is being closed. */
  act: (method: string, url: string, body?: unknown, done?: string, now?: boolean) => Promise<boolean>
  toast: (text: string) => void
  openSurah: (n: number) => void
  openProfile: () => void
  openAdd: (from?: Adding) => void
}
export const Ctx = createContext<Store | null>(null)
export const useStore = () => useContext(Ctx)!

export function useStoreValue(state: State | null, setState: (s: State | null) => void) {
  const [message, setMessage] = useState<{ text: string; id: number } | null>(null)
  const [surah, openSurah] = useState<number | null>(null)
  const [profile, setProfile] = useState(false)
  const [adding, setAdding] = useState<Adding | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const changes = useRef(0)
  const timer = useRef(0)
  const toast = (text: string) => {
    clearTimeout(timer.current)
    setMessage({ text, id: Date.now() })
    timer.current = window.setTimeout(() => setMessage(null), 2600)
  }
  // One request at a time, so an older answer never replaces a newer one.
  const act: Store['act'] = (method, url, body, done, now) => {
    changes.current++
    const run = (now ? Promise.resolve() : queue.current).then(async () => {
      try {
        setState(await api(method, url, body))
        if (done) toast(done)
        return true
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) setState(null)
        toast((e as Error).message)
        return false
      }
    })
    queue.current = Promise.all([queue.current, run])
    return run
  }
  // Coming back to the app, or a new day beginning while it is open, shows what is true now.
  const signedIn = !!state
  useEffect(() => {
    if (!signedIn) return
    let day = isoDay()
    const refresh = async () => {
      day = isoDay()
      await queue.current
      const before = changes.current
      try {
        const s = await api('GET', '/state')
        if (changes.current === before) setState(s) // otherwise the change brings a newer answer
      } catch (e) { if (e instanceof ApiError && e.status === 401) setState(null) }
    }
    const seen = () => { if (!document.hidden) refresh() }
    const timer = setInterval(() => { if (!document.hidden && isoDay() !== day) refresh() }, 20000)
    document.addEventListener('visibilitychange', seen)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', seen) }
  }, [signedIn])
  const d = useMemo(() => state && derive(state), [state])
  const value: Store | null = state && d ? { state, d, act, toast, openSurah, openProfile: () => setProfile(true), openAdd: (from = {}) => setAdding(from) } : null
  return { value, message, surah, closeSurah: () => openSurah(null), profile, closeProfile: () => setProfile(false), adding, closeAdd: () => setAdding(null) }
}
export const Provider = ({ value, children }: { value: Store; children: ReactNode }) => <Ctx.Provider value={value}>{children}</Ctx.Provider>
