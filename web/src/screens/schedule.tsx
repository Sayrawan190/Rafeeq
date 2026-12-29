import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Bookmark, BookOpen, Calendar, CalendarArrowDown, CalendarDays, ChevronLeft, CircleCheck, Circle, Clock, ListChecks, Plus, RefreshCw, Square, SquareCheck, Trash2, X } from 'lucide-react'
import type { Kind, Task } from '../api'
import { count, dayIndex, DAYS, KIND, MINUTES, STATUS, SURAHS, weekRange } from '../lib'
import { Burst, HoldButton, ItemList, Swipe } from '../motion'
import { go } from '../router'
import { dragStack } from '../stack'
import { useStore } from '../store'
import { Modal, Select, Stepper } from '../ui'

export function TaskRow({ task, onOpen }: { task: Task; onOpen: () => void }) {
  const { act } = useStore()
  const next = (task.day + 1) % 7
  // Celebrates only when the task becomes done, not when it is shown done.
  const was = useRef(task.done)
  const [bursts, setBursts] = useState(0)
  useEffect(() => { if (task.done && !was.current) setBursts((n) => n + 1); was.current = task.done }, [task.done])
  return (
    <Swipe label={`الى ${DAYS[next]}`} icon={<CalendarArrowDown />} onAction={() => act('PUT', '/tasks/move', { ids: [task.id], day: next }, `نُقلت المهمة الى يوم ${DAYS[next]}`)}>
      <div className="task" data-done={task.done || undefined}>
        <div className="task-side">
          <span className={`kind ${task.kind}`}>{KIND[task.kind]}</span>
          <button role="checkbox" aria-checked={task.done} aria-label={`${KIND[task.kind]} سورة ${SURAHS[task.surah - 1].name}`}
            onClick={() => act('PUT', `/tasks/${task.id}/done`, { done: !task.done }, task.done ? undefined : 'أحسنت، تقبّل الله منك')}>
            {task.done ? <CircleCheck /> : <Circle />}{bursts > 0 && <Burst key={bursts} />}
          </button>
        </div>
        <button className="task-main" onClick={onOpen}>
          <b>سورة {SURAHS[task.surah - 1].name}</b>
          <small>من صفحة {task.from} الى {task.to}</small>
        </button>
      </div>
    </Swipe>
  )
}

/** A task while several are being picked. Once picked, it can be dragged along with the others. */
function PickRow({ task, on, onToggle, onGrab }: { task: Task; on: boolean; onToggle: () => void; onGrab: (e: PointerEvent<HTMLElement>) => void }) {
  return (
    <button className="task pick-task" role="checkbox" aria-checked={on} data-grab={on || undefined} onClick={onToggle} onPointerDown={on ? onGrab : undefined} onContextMenu={(e) => e.preventDefault()}>
      <span className="task-side"><span className={`kind ${task.kind}`}>{KIND[task.kind]}</span>{on ? <SquareCheck /> : <Square />}</span>
      <span className="task-main"><b>سورة {SURAHS[task.surah - 1].name}</b><small>من صفحة {task.from} الى {task.to}</small></span>
    </button>
  )
}

export function TaskSheet({ task, onClose }: { task: Task; onClose: () => void }) {
  const { act } = useStore()
  const s = SURAHS[task.surah - 1]
  return (
    <Modal kind="sheet" label="تفاصيل المهمة" onClose={onClose}>
      <span className="grab" />
      <header className="sheet-head">
        <h2><BookOpen strokeWidth={1.6} />{KIND[task.kind]} سورة {s.name}</h2>
        <div className="sheet-close"><button aria-label="إغلاق" onClick={onClose}><X strokeWidth={3} /></button><span className="tag">مكررة</span></div>
      </header>
      <ul className="facts">
        <li><BookOpen />من صفحة {task.from} الى صفحة {task.to}</li>
        <li><Calendar />اليوم : {DAYS[task.day]}</li>
        <li><Clock />مدة ال{KIND[task.kind]}: نحو {count((task.to - task.from + 1) * MINUTES[task.kind], 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة')}</li>
      </ul>
      <div className="sheet-actions">
        <HoldButton className="danger" ask="حذف المهمة؟" onConfirm={async () => { if (await act('DELETE', `/tasks/${task.id}`, undefined, 'حُذفت المهمة')) onClose() }}>
          <Trash2 />حذف المهمة</HoldButton>
        <button onClick={async () => { if (await act('PUT', `/tasks/${task.id}/done`, { done: !task.done }, task.done ? undefined : 'أحسنت، تقبّل الله منك')) onClose() }}>
          <SquareCheck />{task.done ? 'إلغاء الإتمام' : 'تمت المهمة'}</button>
      </div>
    </Modal>
  )
}

/** Small pieces thrown around the tick: angle, distance and colour. */
const CONFETTI = Array.from({ length: 16 }, (_, i) => ({
  '--turn': `${i * 22.5 + (i % 3) * 5}deg`, '--far': `${[44, 60, 50, 70][i % 4]}px`, background: ['#e0b04f', '#7fc46a', '#e27f5d', '#5fae9c'][i % 4], animationDelay: `${120 + (i % 3) * 35}ms`,
}) as CSSProperties)

export function Schedule() {
  const { state, d, act, toast, planSurah, planFor } = useStore()
  const today = dayIndex()
  const [draft, setDraft] = useState(() => {
    const s = SURAHS[(planSurah ?? 78) - 1]
    return { kind: (planSurah && d.isHeld(s.n) ? 'review' : 'hifz') as Kind, surah: s.n, from: s.start, to: s.end, day: today }
  })
  useEffect(() => { planFor(null) }, [])
  const [open, setOpen] = useState<string | null>(null)
  /** Tasks picked to be moved together. null: not picking. */
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const chosen = state.tasks.filter((t) => picked?.has(t.id))
  const moveTo = async (day: number) => {
    if (await act('PUT', '/tasks/move', { ids: chosen.map((t) => t.id), day }, `${chosen.length > 1 ? 'نُقلت المهام' : 'نُقلت المهمة'} الى يوم ${DAYS[day]}`)) setPicked(null)
  }
  const grab = (e: PointerEvent<HTMLElement>) => {
    if (e.button || !e.isPrimary) return
    dragStack(e.nativeEvent, e.currentTarget, [...document.querySelectorAll<HTMLElement>('.pick-task[aria-checked=true]')], { can: (day) => chosen.some((t) => t.day !== day), over: setOver, drop: moveTo })
  }
  const [adding, setAdding] = useState<'idle' | 'busy' | 'done'>('idle')
  const button = useRef<HTMLButtonElement>(null)
  const locked = useRef(false) // state alone is too late for two taps in a row
  const refuse = () => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    button.current?.animate({ translate: calm ? ['0', '0'] : ['0', '-9px', '8px', '-6px', '5px', '-2px', '0'], backgroundColor: ['#b4583c', '#b4583c', '#b4583c', getComputedStyle(button.current).backgroundColor] }, { duration: 480, easing: 'ease-out' })
  }
  const add = async () => {
    if (locked.current) return
    // Known here already, so the button can refuse at once.
    if (state.tasks.some((t) => t.kind === draft.kind && t.surah === draft.surah && t.from === draft.from && t.to === draft.to && t.day === draft.day)) {
      toast('هذه المهمة موجودة في جدولك لنفس اليوم')
      return refuse()
    }
    locked.current = true
    setAdding('busy')
    const wiped = new Promise((r) => setTimeout(r, 320))
    const ok = await act('POST', '/tasks', draft, `أُضيفت المهمة الى يوم ${DAYS[draft.day]}`)
    const reset = () => { locked.current = false; setAdding('idle') }
    if (!ok) { reset(); return refuse() }
    await wiped
    setAdding('done')
    setTimeout(reset, 1600)
  }
  const s = SURAHS[draft.surah - 1]
  const sum = (kind: Kind, done: boolean) => state.tasks.filter((t) => t.kind === kind && t.done === done).reduce((a, t) => a + t.to - t.from + 1, 0)
  const opened = state.tasks.find((t) => t.id === open)

  return (
    <>
      <header className="page-head"><h1>جدولي</h1><p>نظّم رحلتك في تعلم القران</p></header>

      <section className="week-card">
        <header><h2>ملخص هذا الاسبوع</h2><button className="history-btn" aria-label={`افتح التاريخ، ${weekRange()}`} onClick={() => go('/history')}><ChevronLeft />{weekRange()}<CalendarDays strokeWidth={1.6} /></button></header>
        <div className="week-stats">
          <div className="gold"><RefreshCw /><b>{sum('review', false)}</b><span>صفحات للمراجعة</span></div>
          <div><Bookmark /><b>{sum('tathbit', true)}</b><span>صفحات مثبتة</span></div>
          <div><BookOpen /><b>{sum('hifz', true)}</b><span>صفحات محفوظة</span></div>
        </div>
      </section>

      <form className="card add-task" onSubmit={(e) => { e.preventDefault(); add() }}>
        <h2>اضف مهمة<span className="plus"><Plus strokeWidth={3} /></span></h2>
        <div className="pills" role="group" aria-label="نوع المهمة">
          {(['hifz', 'tathbit', 'review'] as Kind[]).map((k) => <button type="button" key={k} aria-pressed={draft.kind === k} onClick={() => setDraft({ ...draft, kind: k })}>{KIND[k]}</button>)}
        </div>
        <div><span className="mini-label green">السورة</span>
          <Select label="السورة" value={draft.surah} options={SURAHS.map((x) => ({ value: x.n, label: `${x.n}. ${x.name} - ${STATUS[d.of(x.n).status]}` }))}
            onChange={(n) => { const x = SURAHS[n - 1]; setDraft({ ...draft, surah: n, from: x.start, to: x.end }) }} />
        </div>
        <div className="two">
          <Stepper label="من صفحة" value={draft.from} min={s.start} max={s.end} onChange={(n) => setDraft((x) => ({ ...x, from: n, to: Math.max(n, x.to) }))} />
          <Stepper label="الى صفحة" value={draft.to} min={s.start} max={s.end} onChange={(n) => setDraft((x) => ({ ...x, to: n, from: Math.min(n, x.from) }))} />
        </div>
        <div><span className="mini-label green">اليوم</span>
          <Select label="اليوم" className="arrows-first" value={draft.day} options={DAYS.map((x, i) => ({ value: i, label: x + (i === today ? ' (اليوم)' : '') }))}
            onChange={(day) => setDraft({ ...draft, day })} />
        </div>
        <button ref={button} className="btn-add confirm" data-phase={adding}>
          <span>اضافة الى الجدول</span>
          <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="16" cy="16" r="13" pathLength="1" /><path d="M10 16.5l4.3 4.2L22.5 12" pathLength="1" /></svg>
          {adding === 'done' && CONFETTI.map((style, i) => <i key={i} style={style} aria-hidden="true" />)}
        </button>
      </form>

      <div className="days" data-picking={!!picked || undefined}>
        {state.tasks.length > 0 && <header className="days-head"><h2>أيام الأسبوع</h2><button className="history-btn" aria-pressed={!!picked} onClick={() => setPicked(picked ? null : new Set())}>{picked ? 'إلغاء التحديد' : 'تحديد عدة مهام'}<ListChecks /></button></header>}
        {DAYS.map((name, i) => {
          const tasks = state.tasks.filter((t) => t.day === i)
          return (
            <section key={name} className="card day" data-day={i} data-over={over === i || undefined}>
              <header><h3>{name}</h3>{i === today && <span className="tag">اليوم</span>}</header>
              <ItemList items={tasks} id={(t) => t.id} empty={<p className="muted">لا مهام</p>}>{(t) => picked
                ? <PickRow task={t} on={picked.has(t.id)} onGrab={grab} onToggle={() => { const s = new Set(picked); if (!s.delete(t.id)) s.add(t.id); setPicked(s) }} />
                : <TaskRow task={t} onOpen={() => setOpen(t.id)} />}</ItemList>
            </section>
          )
        })}
      </div>
      {picked && createPortal(
        <div className="pick-bar">
          {chosen.length ? <><b>{count(chosen.length, 'مهمة واحدة', 'مهمتان', 'مهام', 'مهمة')}</b><small>اسحبها الى يوم، أو</small>
            <Select label="انقل المهام المحددة الى يوم" value={-1} options={[{ value: -1, label: 'اختر اليوم' }, ...DAYS.map((label, value) => ({ value, label }))]} onChange={moveTo} /></>
            : <span>اختر المهام التي تريد نقلها ليوم آخر</span>}
        </div>, document.body)}
      {opened && <TaskSheet task={opened} onClose={() => setOpen(null)} />}
    </>
  )
}
