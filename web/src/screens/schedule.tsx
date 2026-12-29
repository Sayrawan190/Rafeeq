import { useEffect, useRef, useState } from 'react'
import { Bookmark, BookOpen, Calendar, CalendarArrowDown, CalendarDays, ChevronLeft, CircleCheck, Circle, Clock, Plus, RefreshCw, SquareCheck, Trash2, X } from 'lucide-react'
import type { Kind, Task } from '../api'
import { addDays, count, dayIndex, DAYS, fmtDay, fmtFull, isoDay, KIND, MINUTES, parseDay, SURAHS, weekRange, weekStart } from '../lib'
import { Burst, HoldButton, ItemList, Swipe } from '../motion'
import { go } from '../router'
import { useStore } from '../store'
import { Modal } from '../ui'

export function TaskRow({ task, onOpen }: { task: Task; onOpen: () => void }) {
  const { act } = useStore()
  // To the day after, or up to today when its day has passed.
  const today = isoDay(), date = task.date < today ? today : isoDay(addDays(parseDay(task.date), 1)), next = DAYS[dayIndex(parseDay(date))]
  // Celebrates only when the task becomes done, not when it is shown done.
  const was = useRef(task.done)
  const [bursts, setBursts] = useState(0)
  useEffect(() => { if (task.done && !was.current) setBursts((n) => n + 1); was.current = task.done }, [task.done])
  return (
    <Swipe label={date === today ? 'إلى اليوم' : `إلى ${next}`} icon={<CalendarArrowDown />} onAction={() => act('PUT', `/tasks/${task.id}/move`, { date }, `نُقلت المهمة إلى يوم ${next}`)}>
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
          <small>من صفحة {task.from} إلى {task.to}</small>
        </button>
      </div>
    </Swipe>
  )
}

/** Also shows weeks ahead, where a task can be deleted but not ticked yet. */
export function TaskSheet({ task, onClose }: { task: Task; onClose: () => void }) {
  const { state, act } = useStore()
  const s = SURAHS[task.surah - 1]
  const now = state.tasks.some((t) => t.id === task.id && t.date === task.date)
  return (
    <Modal kind="sheet" label="تفاصيل المهمة" onClose={onClose}>
      <span className="grab" />
      <header className="sheet-head">
        <h2><BookOpen strokeWidth={1.6} />{KIND[task.kind]} سورة {s.name}</h2>
        <div className="sheet-close"><button aria-label="إغلاق" onClick={onClose}><X strokeWidth={3} /></button><span className="tag">{task.repeats ? 'مكررة' : 'مرة واحدة'}</span></div>
      </header>
      <ul className="facts">
        <li><BookOpen />من صفحة {task.from} إلى صفحة {task.to}</li>
        <li><Calendar />اليوم : {fmtFull(task.date)}{task.repeats && '، ويتكرر كل أسبوع'}</li>
        <li><Clock />مدة ال{KIND[task.kind]}: نحو {count((task.to - task.from + 1) * MINUTES[task.kind], 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة')}</li>
      </ul>
      <div className="sheet-actions">
        <HoldButton className="danger" ask="حذف المهمة؟" onConfirm={async () => { if (await act('DELETE', `/tasks/${task.id}`, undefined, 'حُذفت المهمة')) onClose() }}>
          <Trash2 />{task.repeats && !now ? 'حذفها من كل الأسابيع' : 'حذف المهمة'}</HoldButton>
        {now && <button onClick={async () => { if (await act('PUT', `/tasks/${task.id}/done`, { done: !task.done }, task.done ? undefined : 'أحسنت، تقبّل الله منك')) onClose() }}>
          <SquareCheck />{task.done ? 'إلغاء الإتمام' : 'تمت المهمة'}</button>}
      </div>
    </Modal>
  )
}

export function Schedule() {
  const { state, openAdd } = useStore()
  const [open, setOpen] = useState<string | null>(null)
  const sum = (kind: Kind, done: boolean) => state.tasks.filter((t) => t.kind === kind && t.done === done).reduce((a, t) => a + t.to - t.from + 1, 0)
  const opened = state.tasks.find((t) => t.id === open)

  return (
    <>
      <div className="plan">
        <header className="page-head"><h1>جدولي</h1><p>نظّم رحلتك في تعلم القرآن</p></header>

        <section className="week-card">
          <header><h2>ملخص هذا الأسبوع</h2><button className="history-btn" aria-label={`افتح التاريخ، ${weekRange()}`} onClick={() => go('/history')}><ChevronLeft />{weekRange()}<CalendarDays strokeWidth={1.6} /></button></header>
          <div className="week-stats">
            <div className="gold"><RefreshCw /><b>{sum('review', false)}</b><span>صفحات للمراجعة</span></div>
            <div><Bookmark /><b>{sum('tathbit', true)}</b><span>صفحات مثبتة</span></div>
            <div><BookOpen /><b>{sum('hifz', true)}</b><span>صفحات محفوظة</span></div>
          </div>
        </section>

        <button className="btn-add with-icon" onClick={() => openAdd()}><Plus strokeWidth={2.6} />أضف مهمة</button>
      </div>

      <div className="days">
        {DAYS.map((name, i) => {
          const date = isoDay(addDays(weekStart(), i))
          return (
            <section key={name} className="card day">
              <header><h3>{name}</h3><small>{fmtDay(date)}</small>{date === isoDay() && <span className="tag">اليوم</span>}<button className="day-add" aria-label={`أضف مهمة يوم ${name}`} onClick={() => openAdd({ date })}><Plus /></button></header>
              <ItemList items={state.tasks.filter((t) => t.day === i)} id={(t) => t.id} empty={<button className="day-empty muted" onClick={() => openAdd({ date })}>لا مهام</button>}>{(t) => <TaskRow task={t} onOpen={() => setOpen(t.id)} />}</ItemList>
            </section>
          )
        })}
      </div>
      <button className="btn-line with-icon ahead" onClick={() => go('/history')}><CalendarDays strokeWidth={1.6} />رتّب الأيام الجاية</button>
      {opened && <TaskSheet task={opened} onClose={() => setOpen(null)} />}
    </>
  )
}
