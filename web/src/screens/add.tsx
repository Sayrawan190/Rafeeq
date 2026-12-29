import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { CalendarPlus, X } from 'lucide-react'
import type { Kind } from '../api'
import { addDays, dayIndex, DAYS, daysSince, fmtFull, isoDay, KIND, parseDay, STATUS, SURAHS, weekStart } from '../lib'
import { calm } from '../motion'
import { useStore, type Adding } from '../store'
import { Modal, Select, Stepper } from '../ui'

interface Draft { kind: Kind; surah: number; from: number; to: number; date: string; repeats: boolean }

/* What was being added stays on the device until it is added, so closing the sheet by mistake loses nothing. */
const KEY = 'rafeeq_draft'
export const forgetDraft = () => localStorage.removeItem(KEY)
function kept(): Draft | null { try { return JSON.parse(localStorage.getItem(KEY)!) } catch { return null } }

/** Small pieces thrown around the tick: angle, distance and colour. */
const CONFETTI = Array.from({ length: 16 }, (_, i) => ({
  '--turn': `${i * 22.5 + (i % 3) * 5}deg`, '--far': `${[44, 60, 50, 70][i % 4]}px`, background: ['#e0b04f', '#7fc46a', '#e27f5d', '#5fae9c'][i % 4], animationDelay: `${120 + (i % 3) * 35}ms`,
}) as CSSProperties)

/** `date` and `surah`: what it was opened from. They replace that part of the draft and leave the rest. */
export function AddSheet({ date, surah, onClose }: Adding & { onClose: () => void }) {
  const { state, d, act, toast } = useStore()
  const today = isoDay(), first = isoDay(weekStart())
  const [draft, setDraft] = useState<Draft>(() => {
    let x = kept() ?? { kind: 'hifz', surah: 78, from: SURAHS[77].start, to: SURAHS[77].end, date: today, repeats: true }
    if (x.date < first) x = { ...x, date: today }
    if (surah && surah !== x.surah) x = { ...x, kind: d.isHeld(surah) ? 'review' : 'hifz', surah, from: SURAHS[surah - 1].start, to: SURAHS[surah - 1].end }
    // A day of this week's schedule is usually meant for every week, a day further ahead for itself.
    if (date && date !== x.date) x = { ...x, date, repeats: date < isoDay(addDays(weekStart(), 7)) }
    return x
  })
  const change = (x: Partial<Draft>) => { const next = { ...draft, ...x }; setDraft(next); localStorage.setItem(KEY, JSON.stringify(next)) }

  const [phase, setPhase] = useState<'idle' | 'busy' | 'done'>('idle')
  const button = useRef<HTMLButtonElement>(null)
  const locked = useRef(false) // state alone is too late for two taps in a row
  const timer = useRef(0)
  const open = useRef(true)
  useEffect(() => { open.current = true; return () => { open.current = false; clearTimeout(timer.current) } }, [])
  const refuse = () => button.current?.animate({ translate: calm() ? ['0', '0'] : ['0', '-9px', '8px', '-6px', '5px', '-2px', '0'], backgroundColor: ['#b4583c', '#b4583c', '#b4583c', getComputedStyle(button.current).backgroundColor] }, { duration: 480, easing: 'ease-out' })
  const day = dayIndex(parseDay(draft.date)), weekly = `كل ${DAYS[day].slice(2)}`
  const add = async () => {
    if (locked.current) return
    // Known here already, so the button can refuse at once.
    if (state.tasks.some((t) => t.kind === draft.kind && t.surah === draft.surah && t.from === draft.from && t.to === draft.to && t.day === day && (t.repeats || t.date === draft.date))) {
      toast('هذه المهمة موجودة في جدولك لنفس اليوم')
      return refuse()
    }
    locked.current = true
    setPhase('busy')
    const wiped = new Promise((r) => setTimeout(r, 320))
    if (!(await act('POST', '/tasks', draft, `أُضيفت المهمة الى ${draft.repeats ? weekly : fmtFull(draft.date)}`))) { locked.current = false; setPhase('idle'); return refuse() }
    forgetDraft()
    await wiped
    if (!open.current) return
    setPhase('done')
    timer.current = window.setTimeout(onClose, 1000)
  }

  const s = SURAHS[draft.surah - 1]
  const days = Array.from({ length: 35 }, (_, i) => isoDay(addDays(new Date(), i)))
  if (draft.date < today) days.unshift(draft.date); else if (!days.includes(draft.date)) days.push(draft.date)
  const near = (iso: string) => ({ 0: ' (اليوم)', [-1]: ' (غداً)' })[daysSince(iso)] ?? ''
  return (
    <Modal kind="sheet" label="أضف مهمة" onClose={onClose}>
      <span className="grab" />
      <header className="sheet-head"><h2><CalendarPlus strokeWidth={1.6} />أضف مهمة</h2><div className="sheet-close"><button aria-label="إغلاق" onClick={onClose}><X strokeWidth={3} /></button></div></header>
      <form className="add-task" onSubmit={(e) => { e.preventDefault(); add() }}>
        <div className="pills" role="group" aria-label="نوع المهمة">
          {(['hifz', 'tathbit', 'review'] as Kind[]).map((k) => <button type="button" key={k} aria-pressed={draft.kind === k} onClick={() => change({ kind: k })}>{KIND[k]}</button>)}
        </div>
        <div><span className="mini-label green">السورة</span>
          <Select label="السورة" value={draft.surah} options={SURAHS.map((x) => ({ value: x.n, label: `${x.n}. ${x.name} - ${STATUS[d.of(x.n).status]}` }))}
            onChange={(n) => change({ surah: n, from: SURAHS[n - 1].start, to: SURAHS[n - 1].end })} />
        </div>
        <div className="two">
          <Stepper label="من صفحة" value={draft.from} min={s.start} max={s.end} onChange={(n) => change({ from: n, to: Math.max(n, draft.to) })} />
          <Stepper label="الى صفحة" value={draft.to} min={s.start} max={s.end} onChange={(n) => change({ to: n, from: Math.min(n, draft.from) })} />
        </div>
        <div><span className="mini-label green">اليوم</span>
          <Select label="اليوم" value={days.indexOf(draft.date)} options={days.map((iso, value) => ({ value, label: fmtFull(iso) + near(iso) }))} onChange={(i) => change({ date: days[i] })} />
        </div>
        <div className="pills four" role="group" aria-label="التكرار">
          <button type="button" aria-pressed={draft.repeats} onClick={() => change({ repeats: true })}>{weekly}</button>
          <button type="button" aria-pressed={!draft.repeats} onClick={() => change({ repeats: false })}>مرة واحدة</button>
        </div>
        <button ref={button} className="btn-add confirm" data-phase={phase}>
          <span>اضافة الى الجدول</span>
          <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="16" cy="16" r="13" pathLength="1" /><path d="M10 16.5l4.3 4.2L22.5 12" pathLength="1" /></svg>
          {phase === 'done' && CONFETTI.map((style, i) => <i key={i} style={style} aria-hidden="true" />)}
        </button>
      </form>
    </Modal>
  )
}
