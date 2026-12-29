import { useEffect, useRef, useState } from 'react'
import { Bookmark, Check, EllipsisVertical, Search, X } from 'lucide-react'
import type { Status } from '../api'
import { ago, fmtDay, isoDay, latinDigits, STATUS, SURAHS } from '../lib'
import { go } from '../router'
import { HoldButton } from '../motion'
import { NoteField } from '../note'
import { useStore } from '../store'
import { Modal, Select, Stepper } from '../ui'

type Filter = 'all' | 'late' | Status
const FILTERS: [Filter, string][] = [['all', 'الكل'], ['memorized', 'محفوظة'], ['mastered', 'مثبتة'], ['learning', 'قيد الحفظ'], ['late', 'تحتاج مراجعة'], ['none', 'لم تُحفظ']]
export const plain = (s: string) => s.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
// Kept while moving between pages.
const view = { filter: 'all' as Filter, juz: 0 }
export const showLate = () => { view.filter = 'late'; view.juz = 0; go('/surahs') }

export function Surahs() {
  const { state, d, act, openSurah } = useStore()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState(view.filter)
  const [juz, setJuz] = useState(view.juz)
  Object.assign(view, { filter, juz })
  const match = (n: number, f: Filter) => f === 'all' || (f === 'late' ? d.isLate(n) : d.of(n).status === f)
  const query = plain(latinDigits(q.trim()))
  const inJuz = SURAHS.filter((s) => !juz || s.byJuz[juz])
  const list = inJuz.filter((s) => match(s.n, filter) && (!query || plain(s.name).includes(query) || String(s.n) === query))
  // Only surahs that begin in the juz, so marking juz 1 does not mark all of Al-Baqarah's neighbours twice.
  const begins = SURAHS.filter((s) => s.juz === juz).map((s) => s.n)
  const bulk = (status: Status) => act('PUT', '/progress', { surahs: begins, status }, `حُدّثت سور الجزء ${juz}`)
  return (
    <>
      <header className="page-head"><h1>السور</h1><p>اضغط على السورة لقراءتها، وعلى النقاط لتحديد حفظك</p></header>
      <div className="tools">
        <label className="field search"><Search /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث باسم السورة أو رقمها" aria-label="بحث" /></label>
        <div className="chips">
          {FILTERS.map(([k, label]) => <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} <small>{SURAHS.filter((s) => match(s.n, k)).length}</small></button>)}
        </div>
        <Select label="الجزء" value={juz} onChange={setJuz} options={Array.from({ length: 31 }, (_, i) => ({ value: i, label: i ? `الجزء ${i}` : 'كل الأجزاء' }))} />
      </div>
      {juz > 0 && begins.length > 0 && (
        <div className="bulk"><span>السور التي تبدأ في الجزء {juz}:</span>
          <button onClick={() => bulk('memorized')}>محفوظة</button><button onClick={() => bulk('mastered')}>مثبتة</button><HoldButton ask={`مسح حفظ سور الجزء ${juz}؟`} onConfirm={() => bulk('none')}>مسح</HoldButton></div>
      )}
      {state.bookmarks.length > 0 && !query && (
        <div className="chips marks" aria-label="العلامات المحفوظة">{state.bookmarks.map((p) => <button key={p} onClick={() => go(`/read/${p}`)}><Bookmark />صفحة {p}</button>)}</div>
      )}
      <div className="card surah-list">
        {list.map((s) => {
          const p = d.of(s.n), held = d.isHeld(s.n), late = d.isLate(s.n)
          return (
            <div className="surah-row" key={s.n}>
              <button className="surah-open" onClick={() => go(`/read/${s.start}`)}>
                <span className="num">{s.n}</span>
                <span><b>{s.name}</b><small>{s.makki ? 'مكية' : 'مدنية'} · {s.ayat} آية · صفحة {s.start}</small></span>
              </button>
              <button className="surah-status" aria-label={`حالة سورة ${s.name}: ${STATUS[p.status]}`} onClick={() => openSurah(s.n)}>
                <span><span className={`badge ${p.status}`}>{STATUS[p.status]}</span>{held && <small className={late ? 'late' : ''}>{late ? 'تحتاج مراجعة' : ago(d.idle(s.n))}</small>}{p.to && <small>آية {p.from} إلى {p.to}</small>}</span>
                <EllipsisVertical />
              </button>
            </div>
          )
        })}
        {!list.length && <p className="muted pad">لا توجد سور مطابقة</p>}
      </div>
    </>
  )
}

/** How much of a surah in progress is memorized so far. */
function Part({ n }: { n: number }) {
  const { d, act } = useStore()
  const s = SURAHS[n - 1], p = d.of(n)
  const [from, setFrom] = useState(p.from ?? 1)
  const [to, setTo] = useState(p.to ?? 1)
  const whole = from === 1 && to === s.ayat
  return (
    <div className="part">
      <span className="mini-label green">حفظت منها</span>
      <div className="two">
        <Stepper label="من آية" value={from} min={1} max={s.ayat} onChange={(x) => { setFrom(x); setTo(Math.max(x, to)) }} />
        <Stepper label="إلى آية" value={to} min={1} max={s.ayat} onChange={(x) => { setTo(x); setFrom(Math.min(x, from)) }} />
      </div>
      {(from !== p.from || to !== p.to) && <button className="btn-add" onClick={() => act('PUT', `/progress/${n}/part`, { from, to }, whole ? `مبارك! أُضيفت سورة ${s.name} إلى إنجازاتك` : 'حُفظ مقدار حفظك')}>{whole ? 'أتممت السورة كاملة' : 'حفظ'}</button>}
    </div>
  )
}

/** Holds what is being typed for a surah until it is time to save it, and sends it at once if the sheet or the app is closed first. */
function useLater(n: number, field: 'note' | 'heldAt' | 'masteredAt') {
  const { act } = useStore()
  const waiting = useRef<string | null>(null)
  const send = async (now = false) => {
    const v = waiting.current
    waiting.current = null
    if (v === null || await act('PATCH', `/progress/${n}`, { [field]: v }, undefined, now)) return true
    if (now) waiting.current ??= v // tried again when the person is back
    return false
  }
  const latest = useRef(send)
  latest.current = send
  useEffect(() => {
    const leave = (e: Event) => { if (e.type === 'pagehide' || document.hidden) latest.current(true) }
    addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', leave)
    return () => { removeEventListener('pagehide', leave); document.removeEventListener('visibilitychange', leave); latest.current() }
  }, [])
  return { hold: (v: string | null) => { waiting.current = v }, send }
}

/** Saved when the person is done with it: while a date is being typed it passes through dates nobody meant. */
function DateField({ n, field, label, value, min }: { n: number; field: 'heldAt' | 'masteredAt'; label: string; value: string; min?: string }) {
  const [typed, setTyped] = useState(value)
  const { hold, send } = useLater(n, field)
  useEffect(() => setTyped(value), [value])
  const save = async () => { if (!typed || !(await send())) setTyped(value) }
  return (
    <label><span className="mini-label green">{label}</span><span className="field"><input type="date" min={min} max={isoDay()} value={typed}
      onChange={(e) => { const v = e.target.value; setTyped(v); hold(v && v !== value ? v : null) }} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save() }} /></span></label>
  )
}

export function SurahSheet({ n, onClose }: { n: number; onClose: () => void }) {
  const { d, act, toast, openAdd } = useStore()
  const s = SURAHS[n - 1], p = d.of(n)
  const [note, setNote] = useState(p.note)
  const later = useLater(n, 'note')
  useEffect(() => { const t = setTimeout(() => later.send(), 900); return () => clearTimeout(t) }, [note])
  // A second tap of a quick double tap would undo the first.
  const marked = useRef(0)
  const mark = () => {
    if (Date.now() - marked.current < 800) return
    marked.current = Date.now()
    act(p.marked ? 'DELETE' : 'POST', `/progress/${n}/review`, undefined, p.marked ? 'أُلغيت مراجعة اليوم' : `سُجّلت مراجعة سورة ${s.name}`)
  }
  const setStatus = (status: Status) => {
    if (status === p.status) return
    const text = status === 'memorized' && p.status !== 'mastered' ? `مبارك! أُضيفت سورة ${s.name} إلى إنجازاتك` : status === 'mastered' ? `مبارك تثبيت سورة ${s.name}` : undefined
    act('PUT', '/progress', { surahs: [n], status }, text)
  }
  return (
    <Modal kind="sheet" label={`سورة ${s.name}`} onClose={onClose}>
      <span className="grab" />
      <header className="sheet-head"><h2>سورة {s.name}</h2><div className="sheet-close"><button aria-label="إغلاق" onClick={onClose}><X strokeWidth={3} /></button></div></header>
      <p className="muted">{s.makki ? 'مكية' : 'مدنية'} · {s.ayat} آية · من صفحة {s.start} إلى {s.end} · الجزء {s.juz}</p>
      <div className="pills four" role="group" aria-label="الحالة">
        {(Object.keys(STATUS) as Status[]).map((k) => <button key={k} aria-pressed={p.status === k} onClick={() => setStatus(k)}>{STATUS[k]}</button>)}
      </div>
      {p.status === 'learning' && <Part n={n} />}
      <div className="split"><span><small>آخر مراجعة</small>{p.lastReview ? `${fmtDay(p.lastReview)} · ${p.reviews} مرة` : 'لم تُسجّل'}</span>
        <button className="btn-small mark" aria-pressed={p.marked} onClick={mark}>{p.marked && <Check strokeWidth={3} />}راجعتها اليوم</button></div>
      {p.heldAt && <div className="two">
        <DateField n={n} field="heldAt" label="تاريخ الحفظ" value={p.before ? '' : p.heldAt} />
        {p.masteredAt && <DateField n={n} field="masteredAt" label="تاريخ التثبيت" value={p.masteredAt} min={p.before ? undefined : p.heldAt} />}
      </div>}
      {p.before && <p className="muted">محفوظة من قبل. إن عرفت تاريخ حفظها فاكتبه، وإلا فاتركه فارغاً.</p>}
      <NoteField label="المتشابهات وملاحظات الأخطاء" value={note} placeholder="مثال: الآية 12 تشتبه مع ..." onChange={(v) => { later.hold(v); setNote(v) }} onFull={() => toast('وصلت الملاحظة إلى أقصى طول')} />
      <div className="two">
        <button className="btn-line" onClick={() => { onClose(); go(`/read/${s.start}`) }}>اقرأ السورة</button>
        <button className="btn-line" onClick={() => { onClose(); openAdd({ surah: n }) }}>أضفها إلى جدولي</button>
      </div>
    </Modal>
  )
}
