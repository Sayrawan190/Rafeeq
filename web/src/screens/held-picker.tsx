import { useState } from 'react'
import { Search, X } from 'lucide-react'
import { count, latinDigits, pagesText, partPages, SURAHS, type Surah } from '../lib'
import { ElasticList, Trail } from '../motion'
import { useStore } from '../store'
import { Modal, Select, Stepper } from '../ui'
import { plain } from './surahs'

/** Picks what was memorized before the app: whole surahs, or the ayat from one number to another. */
function HeldPicker({ onDone, skip }: { onDone?: () => void; skip?: string }) {
  const { d, act } = useStore()
  const [q, setQ] = useState('')
  const [juz, setJuz] = useState(0)
  /** Picked surahs. null: the whole surah. */
  const [picked, setPicked] = useState<ReadonlyMap<number, { from: number; to: number } | null>>(new Map())
  const [busy, setBusy] = useState(false)
  const query = plain(latinDigits(q.trim()))
  const list = SURAHS.filter((s) => !d.isHeld(s.n) && (!juz || s.juz === juz) && (!query || plain(s.name).includes(query) || String(s.n) === query))
  const all = list.length > 0 && list.every((s) => picked.has(s.n))
  const edit = (f: (m: Map<number, { from: number; to: number } | null>) => void) => setPicked((old) => { const m = new Map(old); f(m); return m })
  const save = async (surahs: number[], parts: { surah: number; from: number; to: number }[]) => {
    setBusy(true)
    const ok = await act('POST', '/setup', { surahs, parts }, surahs.length + parts.length ? 'أُضيفت إلى محفوظك' : undefined)
    if (ok) onDone?.(); else setBusy(false)
  }
  const add = () => save([...picked].filter(([, r]) => !r).map(([n]) => n), [...picked].flatMap(([surah, r]) => r ? [{ surah, ...r }] : []))
  const row = (s: Surah) => {
    const on = picked.has(s.n), range = picked.get(s.n)
    return (
      <div className="pick" key={s.n}>
        <label><input type="checkbox" checked={on} onChange={() => edit((m) => { if (on) m.delete(s.n); else m.set(s.n, null) })} /><b>{s.name}</b></label>
        {on && s.pages > 1 ? <button type="button" className="tag" onClick={() => edit((m) => m.set(s.n, range ? null : { from: 1, to: s.ayat }))}>{range ? 'السورة كاملة' : 'حدّد الآيات'}</button> : <small>الجزء {s.juz}</small>}
        {range && <div className="range two">
          <Stepper label="من آية" value={range.from} min={1} max={s.ayat} onChange={(n) => edit((m) => m.set(s.n, { from: n, to: Math.max(n, range.to) }))} />
          <Stepper label="إلى آية" value={range.to} min={1} max={s.ayat} onChange={(n) => edit((m) => m.set(s.n, { from: Math.min(n, range.from), to: n }))} />
          <small>{range.from === 1 && range.to === s.ayat ? `السورة كاملة، ${s.ayat} آية` : `نحو ${pagesText(Math.max(1, Math.round(partPages(s.n, range.from, range.to).total)))}`}</small>
        </div>}
      </div>
    )
  }
  return (
    <>
      <label className="field search"><Search /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث باسم السورة او رقمها" aria-label="بحث" /></label>
      <Select label="الجزء" value={juz} onChange={setJuz} options={Array.from({ length: 31 }, (_, i) => ({ value: i, label: i ? `السور التي تبدأ في الجزء ${i}` : 'كل الأجزاء' }))} />
      <ElasticList className="pick-list" key={`${juz} ${query}`}>
        {list.length > 1 && <div className="pick all"><label><input type="checkbox" checked={all} onChange={() => edit((m) => { for (const s of list) if (all) m.delete(s.n); else if (!m.has(s.n)) m.set(s.n, null) })} /><b>تحديد الكل</b></label><small>{list.length}</small></div>}
        {list.map(row)}
        {!list.length && <p className="muted pad">لا توجد سور هنا غير ما أضفته</p>}
      </ElasticList>
      <button className="btn-add" disabled={!picked.size || busy} onClick={add}>{picked.size ? `إضافة ${count(picked.size, 'سورة واحدة', 'سورتين', 'سور', 'سورة')}` : 'إضافة'}</button>
      {skip && <button className="link-btn" disabled={busy} onClick={() => save([], [])}>{skip}</button>}
    </>
  )
}

/** The second and last step of a new profile. */
export const ChooseHeld = () => (
  <main className="screen setup">
    <header><Trail total={2} done={1} next label="الخطوة 2 من 2" /><h1>محفوظك السابق</h1><p className="muted">حدّد ما حفظته من قبل، سوراً كاملة أو آيات من سورة.</p></header>
    <HeldPicker skip="تخطي، سأبدأ من الصفر" />
  </main>
)

export const HeldSheet = ({ onClose }: { onClose: () => void }) => (
  <Modal kind="sheet" label="محفوظك السابق" onClose={onClose}>
    <span className="grab" />
    <header className="sheet-head"><h2>محفوظك السابق</h2><div className="sheet-close"><button aria-label="إغلاق" onClick={onClose}><X strokeWidth={3} /></button></div></header>
    <HeldPicker onDone={onClose} />
  </Modal>
)
