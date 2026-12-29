import { isoDay } from './lib'

export type Status = 'none' | 'learning' | 'memorized' | 'mastered'
export type Kind = 'hifz' | 'tathbit' | 'review'
/** The kinds of notification a user can switch off. */
export type NotifyType = 'ward' | 'review' | 'rival' | 'duel' | 'lead'
/** `from` and `to`: the ayat memorized so far of a surah in progress. `before`: memorized before using the app, so `heldAt` is only the day it was added. */
export interface Progress { surah: number; status: Status; heldAt: string | null; before: boolean; from: number | null; to: number | null; masteredAt: string | null; note: string; lastReview: string | null; reviews: number; /** Marked as reviewed today on the surah itself, not through a task. */ marked: boolean }
/** A task as it falls in one week, on `date`. `repeats`: every week, otherwise on that date only. */
export interface Task { id: string; kind: Kind; surah: number; from: number; to: number; day: number; date: string; repeats: boolean; done: boolean }
export interface State {
  user: { id: string; name: string; username: string | null; onboarded: boolean; email: string; phone: string; theme: 'light' | 'dark'; goal: number; lastPage: number | null; notifyOff: NotifyType[]; remindHour: number }
  progress: Progress[]
  /** This week's. Later ones come from /history. */
  tasks: Task[]
  activity: string[]
  bookmarks: number[]
  /** People waiting for an answer to their competition request. */
  requests: number
}

/** One side of the competition screen. `ward` counts today's tasks; `pages` are pages finished from the schedule. */
export interface Standing {
  username: string; name: string; lastPage: number | null
  ward: { done: number; total: number }; pages: { today: number; week: number }
  reviewedToday: number; streak: number; surahs: number; mastered: number; heldPages: number
}
/** The weekly challenge: this week's points, last week's (null when nobody scored), and finished weeks won and lost. */
export interface Duel { mine: number; theirs: number; last: { mine: number; theirs: number } | null; wins: number; losses: number }
export interface Rival extends Standing { duel: Duel }
export interface Standings { me: Standing; rivals: Rival[]; incoming: { username: string; name: string }[]; outgoing: string[] }

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export async function api<T = State>(method: string, url: string, body?: unknown): Promise<T> {
  let r: Response
  try {
    r = await fetch('/api' + url, {
      method, keepalive: method !== 'GET', // a change still arrives if the app is closed right after it
      headers: { 'x-today': isoDay(), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'تعذّر الاتصال، تأكد من الإنترنت وحاول مرة أخرى')
  }
  const data = await r.json().catch(() => null)
  if (!r.ok) throw new ApiError(r.status, data?.error ?? 'حدث خطأ، حاول مرة أخرى')
  return data as T
}
