import type { State } from './api'
import { addDays, isoDay, weekStart } from './lib'
import type { Theme } from './theme'

/** What the last visit looked like, kept on the device so the first paint has its colours and proportions. No names or progress. index.html reads the theme from it too. */
interface Shape { theme: Theme; days: number[]; page: boolean; /** `last`: with a result from last week. */ rivals?: 'none' | 'new' | 'last' }
const KEY = 'rafeeq_shape'
export const readShape = (): Shape | null => { try { return JSON.parse(localStorage.getItem(KEY)!) } catch { return null } }
export const shape = readShape()

export function keepShape(s: Partial<Shape> | null) {
  if (s) localStorage.setItem(KEY, JSON.stringify({ ...readShape(), ...s })); else localStorage.removeItem(KEY)
}
export const shapeOf = ({ user, tasks }: State): Partial<Shape> => ({ theme: user.theme, page: !!user.lastPage, days: Array.from({ length: 7 }, (_, d) => tasks.filter((t) => t.day === d).length) })

/** Stand-in data of the same shape. Drawn under .bones, where its words turn into grey bars. */
export const boneState = ({ days, page, theme }: Shape): State => ({
  user: { id: '', name: 'رفيق', username: 'rafeeq', onboarded: true, email: '', phone: '', theme, goal: 5, lastPage: page ? 582 : null, notifyOff: [], remindHour: 20 },
  progress: [], activity: [], bookmarks: [], requests: 0,
  tasks: days.flatMap((n, day) => Array.from({ length: n }, (_, i) => ({ id: `${day}-${i}`, kind: 'hifz' as const, surah: 78, from: 582, to: 583, day, date: isoDay(addDays(weekStart(), day)), repeats: true, done: false }))),
})
