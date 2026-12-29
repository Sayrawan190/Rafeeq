import ayat from '../../shared/ayat.json'
import surahs from '../../shared/surahs.json'
import type { Kind, Progress, State, Status } from './api'

export interface Surah { n: number; name: string; ayat: number; makki: boolean; start: number; end: number; juz: number; pages: number; byJuz: Record<string, number> }
export const SURAHS = surahs as unknown as Surah[]
export const STATUS: Record<Status, string> = { none: 'لم تُحفظ', learning: 'قيد الحفظ', memorized: 'محفوظة', mastered: 'مثبتة' }
export const KIND: Record<Kind, string> = { hifz: 'حفظ', tathbit: 'تثبيت', review: 'مراجعة' }
/** Rough minutes per page, for the time shown on a task. */
export const MINUTES: Record<Kind, number> = { hifz: 20, tathbit: 10, review: 5 }
export const DAYS = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة']
export const REVIEW_DAYS = 14

const pad = (n: number) => String(n).padStart(2, '0')
export const isoDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const parseDay = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
export const daysSince = (s: string) => Math.round((parseDay(isoDay()).getTime() - parseDay(s).getTime()) / 864e5)
export const dayIndex = (d = new Date()) => (d.getDay() + 1) % 7
export const weekStart = (d = new Date()) => addDays(d, -dayIndex(d))

const LOCALE = 'ar-EG-u-nu-latn'
export const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(LOCALE, o)
export const fmtDay = (s: string) => fmt(parseDay(s), { day: 'numeric', month: 'long' })
export const fmtFull = (s: string) => fmt(parseDay(s), { weekday: 'long', day: 'numeric', month: 'long' })
export const hijri = () => new Date().toLocaleDateString('ar-SA-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' })
export function weekRange(a = weekStart()) {
  const b = addDays(a, 6)
  const month = (d: Date) => fmt(d, { month: 'long' })
  return a.getMonth() === b.getMonth() ? `${a.getDate()}-${b.getDate()} ${month(a)}` : `${a.getDate()} ${month(a)} - ${b.getDate()} ${month(b)}`
}
/** Arabic plural: count(3, 'صفحة', 'صفحتان', 'صفحات') */
export function count(n: number, one: string, two: string, few: string, many = one) {
  if (n === 1) return one
  if (n === 2) return two
  const r = n % 100
  return `${n} ${r >= 3 && r <= 10 ? few : many}`
}
export const pagesText = (n: number) => count(n, 'صفحة واحدة', 'صفحتان', 'صفحات', 'صفحة')
export const ago = (n: number | null) => n === null ? 'لم تُراجع بعد' : n <= 0 ? 'اليوم' : n === 1 ? 'أمس' : `قبل ${n === 2 ? 'يومين' : count(n, '', '', 'أيام', 'يوماً')}`
/** Turns Arabic digits typed on a phone keyboard into 0-9. */
export const latinDigits = (s: string) => s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))

/** Pages filled by some ayat of a surah, in total and within each juz. */
export function partPages(surah: number, from: number, to: number) {
  const byJuz: Record<number, number> = {}
  let total = 0
  for (let a = from; a <= to; a++) {
    const size = ayat.size[surah - 1][a - 1] / 1e4
    const juz = ayat.juz.findLastIndex(([s, first]) => s < surah || (s === surah && first <= a)) + 1
    total += size
    byJuz[juz] = (byJuz[juz] ?? 0) + size
  }
  return { total, byJuz }
}

export function derive(state: State) {
  const by = new Map(state.progress.map((p) => [p.surah, p]))
  const of = (n: number): Progress => by.get(n) ?? { surah: n, status: 'none', heldAt: null, before: false, from: null, to: null, masteredAt: null, note: '', lastReview: null, reviews: 0, marked: false }
  const isHeld = (n: number) => ['memorized', 'mastered'].includes(of(n).status)
  /** Days since the surah was last reviewed (or memorized, if never reviewed). */
  const idle = (n: number) => {
    const p = of(n), last = [p.lastReview, p.heldAt].filter((x) => x !== null).sort().at(-1)
    return last ? daysSince(last) : null
  }
  const isLate = (n: number) => { if (!isHeld(n)) return false; const d = idle(n); return d === null || d >= REVIEW_DAYS }
  const held = SURAHS.filter((s) => isHeld(s.n))
  const parts = new Map(state.progress.flatMap((p) => p.from && p.to ? [[p.surah, { from: p.from, to: p.to, ...partPages(p.surah, p.from, p.to) }] as const] : []))
  const juz = Array.from({ length: 30 }, (_, i) => {
    let all = 0, mine = 0
    for (const s of SURAHS) { const w = s.byJuz[i + 1] ?? 0; all += w; mine += isHeld(s.n) ? w : parts.get(s.n)?.byJuz[i + 1] ?? 0 }
    return Math.min(1, mine / all)
  })
  const wins = held.flatMap((s) => {
    const p = of(s.n), r: { surah: Surah; kind: 'hifz' | 'tathbit'; date: string }[] = []
    if (p.heldAt && !p.before) r.push({ surah: s, kind: 'hifz', date: p.heldAt })
    if (p.masteredAt) r.push({ surah: s, kind: 'tathbit', date: p.masteredAt })
    return r
  }).sort((a, b) => b.date.localeCompare(a.date) || b.surah.n - a.surah.n)
  const active = new Set(state.activity)
  let streak = 0
  for (let d = active.has(isoDay()) ? new Date() : addDays(new Date(), -1); active.has(isoDay(d)); d = addDays(d, -1)) streak++
  return {
    of, isHeld, isLate, idle, held, parts, juz, wins, active, streak,
    heldPages: held.reduce((a, s) => a + s.pages, 0) + [...parts.values()].reduce((a, p) => a + p.total, 0),
    late: SURAHS.filter((s) => isLate(s.n)).sort((a, b) => (idle(b.n) ?? 1e4) - (idle(a.n) ?? 1e4)),
  }
}
