import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, type State } from './api'
import { derive } from './lib'

/** Opens the sheet that adds a task, from a day or a surah. */
export interface Adding { date?: string; surah?: number }
export interface Store {
  state: State
  d: ReturnType<typeof derive>
  /** Sends a change and shows the server's answer. Resolves to false when it failed. */
  act: (method: string, url: string, body?: unknown, done?: string) => Promise<boolean>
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
  const timer = useRef(0)
  const toast = (text: string) => {
    clearTimeout(timer.current)
    setMessage({ text, id: Date.now() })
    timer.current = window.setTimeout(() => setMessage(null), 2600)
  }
  // One request at a time, so an older answer never replaces a newer one.
  const act: Store['act'] = (method, url, body, done) => {
    const run = queue.current.then(async () => {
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
    queue.current = run
    return run
  }
  const d = useMemo(() => state && derive(state), [state])
  const value: Store | null = state && d ? { state, d, act, toast, openSurah, openProfile: () => setProfile(true), openAdd: (from = {}) => setAdding(from) } : null
  return { value, message, surah, closeSurah: () => openSurah(null), profile, closeProfile: () => setProfile(false), adding, closeAdd: () => setAdding(null) }
}
export const Provider = ({ value, children }: { value: Store; children: ReactNode }) => <Ctx.Provider value={value}>{children}</Ctx.Provider>
