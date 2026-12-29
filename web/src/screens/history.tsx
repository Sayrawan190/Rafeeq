import { useEffect, useState } from 'react'
import { ArrowRight, Bookmark, BookOpen, CalendarClock, Check, ChevronLeft, ChevronRight, Plus, RefreshCw, Star, X } from 'lucide-react'
import { api, type Kind } from '../api'
import { addDays, count, dayIndex, DAYS, fmt, fmtFull, isoDay, KIND, pagesText, parseDay, SURAHS, weekRange, weekStart } from '../lib'
import { back } from '../router'
import { Melt } from '../motion'
import { useStore } from '../store'
import { Select } from '../ui'
import { TaskSheet } from './schedule'

/** task: finished from the schedule. missed: its day passed without it. planned: due today or later. review: marked on the surah itself. */
interface Item { day: string; type: 'task' | 'missed' | 'planned' | 'review' | 'held' | 'mastered'; surah: number; kind?: Kind; from?: number; to?: number; times?: number; id?: string; repeats?: boolean }

const monthNo = (d: Date) => d.getFullYear() * 12 + d.getMonth()
const AHEAD = 12 // months
const monthStart = (n: number) => new Date(Math.floor(n / 12), n % 12, 1)

const LOOK: Record<Item['type'], { Icon: typeof Check; text: (i: Item) => string }> = {
  task: { Icon: Check, text: (i) => `${KIND[i.kind!]} · من صفحة ${i.from} الى ${i.to}` },
  missed: { Icon: X, text: (i) => `${KIND[i.kind!]} لم تُنجز · من صفحة ${i.from} الى ${i.to}` },
  planned: { Icon: CalendarClock, text: (i) => `${KIND[i.kind!]} · من صفحة ${i.from} الى ${i.to}${i.repeats ? ' · كل أسبوع' : ''}` },
  review: { Icon: RefreshCw, text: (i) => i.times! > 1 ? `راجعتها ${count(i.times!, 'مرة', 'مرتين', 'مرات', 'مرة')}` : 'راجعتها' },
  held: { Icon: Check, text: () => 'أتممت حفظها' },
  mastered: { Icon: Star, text: () => 'أتممت تثبيتها' },
}

export function History() {
  const { state, d, openSurah, openAdd } = useStore()
  const today = isoDay(), now = monthNo(new Date())
  const [day, setDay] = useState(today)
  const [month, setMonth] = useState(now)
  const [items, setItems] = useState<Item[] | null>(null)
  const [open, setOpen] = useState<Item | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  const oldest = [state.activity[0], d.wins.at(-1)?.date].filter((x) => x !== undefined).sort()[0]
  const first = Math.min(now, oldest ? monthNo(parseDay(oldest)) : now)
  const start = weekStart(monthStart(month))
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
  const from7 = weekStart(parseDay(day)), ahead = isoDay(from7) > today
  const week = Array.from({ length: 7 }, (_, i) => byDay.get(isoDay(addDays(from7, i))) ?? []).flat()
  const pages = (kind: Kind) => items ? week.filter((i) => i.type === (ahead ? 'planned' : 'task') && i.kind === kind).reduce((a, i) => a + i.to! - i.from! + 1, 0) : 0
  const missed = week.filter((i) => i.type === 'missed').reduce((a, i) => a + i.to! - i.from! + 1, 0)
  // While loading, stand-in rows under .bones for a day known to have something.
  const known = day < today ? Number(d.active.has(day)) : state.tasks.filter((t) => t.day === dayIndex(parseDay(day)) && (t.repeats || t.date === day)).length
  const list: Item[] = items ? byDay.get(day) ?? [] : Array.from({ length: known }, () => ({ day, type: 'task', surah: 78, kind: 'hifz', from: 582, to: 583 }))
  const pick = (iso: string) => {
    setDay(iso)
    // Nothing to look at on an empty day ahead, so it goes straight to adding.
    if (iso > today && items && !byDay.has(iso)) openAdd({ date: iso })
  }

  const summary = <>
    <section className="card day-log" aria-live="polite">
      <header className="card-head"><h2>{fmtFull(day)}</h2>{day === today && <span className="tag">اليوم</span>}</header>
      {list.length ? list.map((i, n) => {
        const { Icon, text } = LOOK[i.type]
        return <button className="win" key={i.id ?? n} onClick={() => i.id ? setOpen(i) : openSurah(i.surah)}><span className={`dot ${i.type}`}><Icon /></span><span><b>سورة {SURAHS[i.surah - 1].name}</b><small>{text(i)}</small></span></button>
      }) : <p className="muted">{day > today ? 'لا مهام في هذا اليوم بعد.' : 'لا يوجد شيء مسجّل في هذا اليوم.'}</p>}
      {day >= today && <button className="btn-add with-icon" onClick={() => openAdd({ date: day })}><Plus strokeWidth={2.6} />أضف مهمة لهذا اليوم</button>}
    </section>

    <section className="week-card">
      <header><h2>{ahead ? 'خطة الاسبوع' : isoDay(from7) === isoDay(weekStart()) ? 'ملخص هذا الاسبوع' : 'ملخص الاسبوع'}</h2><span>{weekRange(from7)}</span></header>
      <div className="week-stats">
        <div className="gold"><RefreshCw /><b>{pages('review')}</b><span>{ahead ? 'صفحات للمراجعة' : 'صفحات راجعتها'}</span></div>
        <div><Bookmark /><b>{pages('tathbit')}</b><span>{ahead ? 'صفحات للتثبيت' : 'صفحات مثبتة'}</span></div>
        <div><BookOpen /><b>{pages('hifz')}</b><span>{ahead ? 'صفحات للحفظ' : 'صفحات محفوظة'}</span></div>
      </div>
      {missed > 0 && <p className="week-missed">فاتك في هذا الاسبوع: {pagesText(missed)}</p>}
    </section>
  </>

  return (
    <>
      <header className="page-head with-btn">
        <div><h1>التاريخ</h1><p>ارجع لأي يوم، أو اضغط يوماً قادماً ورتّب مهامه</p></div>
        <button className="square-btn back-btn" aria-label="رجوع" onClick={() => back('/schedule')}><ArrowRight /></button>
      </header>

      <div className="cols">
        <section className="card calendar">
          <div className="month-nav">
            <button aria-label="الشهر السابق" disabled={month <= first} onClick={() => show(month - 1)}><ChevronRight /></button>
            <Select label="الشهر" value={month} onChange={show} options={Array.from({ length: now + AHEAD - first + 1 }, (_, i) => ({ value: first + i, label: fmt(monthStart(first + i), { month: 'long', year: 'numeric' }) }))} />
            <button aria-label="الشهر التالي" disabled={month >= now + AHEAD} onClick={() => show(month + 1)}><ChevronLeft /></button>
          </div>
          <div className="cal-grid" aria-busy={!items}>
            {DAYS.map((n) => <span key={n} className="cal-name">{n.replace('ال', '')}</span>)}
            {Array.from({ length: weeks * 7 }, (_, i) => {
              const date = addDays(start, i), iso = isoDay(date), has = byDay.get(iso)
              const mark = has?.some((x) => x.type !== 'missed' && x.type !== 'planned') ? 'done' : has?.some((x) => x.type === 'missed') ? 'missed' : has && 'planned'
              return (
                <button key={iso} aria-pressed={iso === day} aria-current={iso === today ? 'date' : undefined}
                  aria-label={`${fmt(date, { weekday: 'long', day: 'numeric', month: 'long' })}${mark ? { done: '، فيه إنجاز', missed: '، فيه مهام فائتة', planned: '، فيه مهام قادمة' }[mark] : ''}`}
                  data-out={monthNo(date) !== month || undefined} data-mark={mark} onClick={() => pick(iso)}>{date.getDate()}</button>
              )
            })}
          </div>
          <ul className="legend"><li>يوم فيه إنجاز</li><li className="mid">مهام قادمة</li><li className="old">مهام فائتة</li></ul>
        </section>

        {error ? <section className="card retry"><p>{error}</p><button className="btn-small" onClick={() => setRetry(retry + 1)}>حاول مرة أخرى</button></section> : <Melt ready={!!items} bones={summary}>{summary}</Melt>}
      </div>
      {open && <TaskSheet task={{ id: open.id!, kind: open.kind!, surah: open.surah, from: open.from!, to: open.to!, day: dayIndex(parseDay(open.day)), date: open.day, repeats: open.repeats!, done: false }} onClose={() => setOpen(null)} />}
    </>
  )
}
