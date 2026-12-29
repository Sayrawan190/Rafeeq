import { useEffect, useState } from 'react'
import { ArrowRight, Bookmark, BookOpen, Check, ChevronLeft, ChevronRight, RefreshCw, Star, X } from 'lucide-react'
import { api, type Kind } from '../api'
import { addDays, count, dayIndex, DAYS, fmt, isoDay, KIND, pagesText, parseDay, SURAHS, weekRange } from '../lib'
import { back } from '../router'
import { Melt } from '../motion'
import { useStore } from '../store'
import { Select } from '../ui'

/** task: finished from the schedule. missed: its day passed without it. review: marked on the surah itself. */
interface Item { day: string; type: 'task' | 'missed' | 'review' | 'held' | 'mastered'; surah: number; kind?: Kind; from?: number; to?: number; times?: number }

const monthNo = (d: Date) => d.getFullYear() * 12 + d.getMonth()
const monthStart = (n: number) => new Date(Math.floor(n / 12), n % 12, 1)

const LOOK: Record<Item['type'], { Icon: typeof Check; text: (i: Item) => string }> = {
  task: { Icon: Check, text: (i) => `${KIND[i.kind!]} · من صفحة ${i.from} الى ${i.to}` },
  missed: { Icon: X, text: (i) => `${KIND[i.kind!]} لم تُنجز · من صفحة ${i.from} الى ${i.to}` },
  review: { Icon: RefreshCw, text: (i) => i.times! > 1 ? `راجعتها ${count(i.times!, 'مرة', 'مرتين', 'مرات', 'مرة')}` : 'راجعتها' },
  held: { Icon: Check, text: () => 'أتممت حفظها' },
  mastered: { Icon: Star, text: () => 'أتممت تثبيتها' },
}

export function History() {
  const { state, d, openSurah } = useStore()
  const today = isoDay(), now = monthNo(new Date())
  const [day, setDay] = useState(today)
  const [month, setMonth] = useState(now)
  const [items, setItems] = useState<Item[] | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  const oldest = [state.activity[0], d.wins.at(-1)?.date].filter((x) => x !== undefined).sort()[0]
  const first = Math.min(now, oldest ? monthNo(parseDay(oldest)) : now)
  const start = addDays(monthStart(month), -dayIndex(monthStart(month)))
  const weeks = Math.ceil((dayIndex(monthStart(month)) + new Date(Math.floor(month / 12), (month % 12) + 1, 0).getDate()) / 7)
  const from = isoDay(start), to = isoDay(addDays(start, weeks * 7 - 1))

  useEffect(() => { setItems(null) }, [from])
  useEffect(() => {
    let live = true
    setError('')
    api<{ items: Item[] }>('GET', `/history?from=${from}&to=${to}`).then((r) => { if (live) setItems(r.items) }, (e: Error) => { if (live) setError(e.message) })
    return () => { live = false }
  }, [from, to, state, retry])

  const show = (n: number) => {
    setMonth(n)
    setDay(n === now ? today : isoDay(monthStart(n)))
  }
  const byDay = new Map<string, Item[]>()
  for (const i of items ?? []) byDay.set(i.day, [...(byDay.get(i.day) ?? []), i])
  const picked = parseDay(day)
  const weekStart = addDays(picked, -dayIndex(picked))
  const week = Array.from({ length: 7 }, (_, i) => byDay.get(isoDay(addDays(weekStart, i))) ?? []).flat()
  const pages = (kind: Kind) => items ? week.filter((i) => i.type === 'task' && i.kind === kind).reduce((a, i) => a + i.to! - i.from! + 1, 0) : 0
  const missed = week.filter((i) => i.type === 'missed').reduce((a, i) => a + i.to! - i.from! + 1, 0)
  // While loading, a stand-in row under .bones for a day known to have something.
  const list: Item[] = items ? byDay.get(day) ?? [] : !d.active.has(day) ? [] : [{ day, type: 'task', surah: 78, kind: 'hifz', from: 582, to: 583 }]

  const summary = <>
    <section className="week-card">
      <header><h2>{isoDay(weekStart) === isoDay(addDays(new Date(), -dayIndex())) ? 'ملخص هذا الاسبوع' : 'ملخص الاسبوع'}</h2><span>{weekRange(weekStart)}</span></header>
      <div className="week-stats">
        <div className="gold"><RefreshCw /><b>{pages('review')}</b><span>صفحات راجعتها</span></div>
        <div><Bookmark /><b>{pages('tathbit')}</b><span>صفحات مثبتة</span></div>
        <div><BookOpen /><b>{pages('hifz')}</b><span>صفحات محفوظة</span></div>
      </div>
      {missed > 0 && <p className="week-missed">فاتك في هذا الاسبوع: {pagesText(missed)}</p>}
    </section>

    <section className="card day-log" aria-live="polite">
      <header className="card-head"><h2>{fmt(picked, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>{day === today && <span className="tag">اليوم</span>}</header>
      {list.length ? list.map((i, n) => {
        const { Icon, text } = LOOK[i.type]
        return <button className="win" key={n} onClick={() => openSurah(i.surah)}><span className={`dot ${i.type}`}><Icon /></span><span><b>سورة {SURAHS[i.surah - 1].name}</b><small>{text(i)}</small></span></button>
      }) : <p className="muted">لا يوجد شيء مسجّل في هذا اليوم.</p>}
    </section>
  </>

  return (
    <>
      <header className="page-head with-btn">
        <div><h1>التاريخ</h1><p>ارجع لأي يوم وشوف وش أنجزت فيه</p></div>
        <button className="square-btn back-btn" aria-label="رجوع" onClick={() => back('/schedule')}><ArrowRight /></button>
      </header>

      <section className="card calendar">
        <div className="month-nav">
          <button aria-label="الشهر السابق" disabled={month <= first} onClick={() => show(month - 1)}><ChevronRight /></button>
          <Select label="الشهر" value={month} onChange={show} options={Array.from({ length: now - first + 1 }, (_, i) => ({ value: now - i, label: fmt(monthStart(now - i), { month: 'long', year: 'numeric' }) }))} />
          <button aria-label="الشهر التالي" disabled={month >= now} onClick={() => show(month + 1)}><ChevronLeft /></button>
        </div>
        <div className="cal-grid" aria-busy={!items}>
          {DAYS.map((n) => <span key={n} className="cal-name">{n.replace('ال', '')}</span>)}
          {Array.from({ length: weeks * 7 }, (_, i) => {
            const date = addDays(start, i), iso = isoDay(date), has = byDay.get(iso)
            const done = has?.some((x) => x.type !== 'missed')
            return (
              <button key={iso} disabled={iso > today} aria-pressed={iso === day} aria-current={iso === today ? 'date' : undefined}
                aria-label={`${fmt(date, { weekday: 'long', day: 'numeric', month: 'long' })}${done ? '، فيه إنجاز' : has ? '، فيه مهام فائتة' : ''}`}
                data-out={monthNo(date) !== month || undefined} data-mark={done ? 'done' : has ? 'missed' : undefined} onClick={() => setDay(iso)}>{date.getDate()}</button>
            )
          })}
        </div>
        <ul className="legend"><li>يوم فيه إنجاز</li><li className="old">مهام فائتة</li></ul>
      </section>

      {error ? <section className="card retry"><p>{error}</p><button className="btn-small" onClick={() => setRetry(retry + 1)}>حاول مرة أخرى</button></section> : <Melt ready={!!items} bones={summary}>{summary}</Melt>}
    </>
  )
}
