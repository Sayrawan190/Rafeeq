import { useState } from 'react'
import { Bookmark, Check, ChevronDown, Star } from 'lucide-react'
import { addDays, count, fmt, fmtDay, isoDay, parseDay, SURAHS, type Surah } from '../lib'
import { ItemList } from '../motion'
import { NoteText } from '../note'
import { useStore } from '../store'
import { Stepper } from '../ui'

const surahsText = (n: number) => count(n, 'سورة واحدة', 'سورتان', 'سور', 'سورة')
const dated = (s: string) => s.slice(0, 4) === isoDay().slice(0, 4) ? fmtDay(s) : fmt(parseDay(s), { day: 'numeric', month: 'long', year: 'numeric' })

/** What has been memorized, kept short: neighbouring surahs share one line, or everything is grouped by juz. */
function Log() {
  const { d, openSurah } = useStore()
  const [by, setBy] = useState<'surah' | 'juz'>('surah')
  const mastered = (s: Surah) => d.of(s.n).status === 'mastered'
  const row = (s: Surah) => {
    const part = d.parts.get(s.n)
    if (part) return <button className="win" key={s.n} onClick={() => openSurah(s.n)}><span className="dot mastered"><Bookmark /></span>
      <span><b>سورة {s.name}</b><small>حفظت من آية {part.from} إلى آية {part.to}</small></span></button>
    const { heldAt, before, masteredAt } = d.of(s.n)
    return <button className="win" key={s.n} onClick={() => openSurah(s.n)}><span className={`dot ${mastered(s) ? 'mastered' : ''}`}>{mastered(s) ? <Star /> : <Check />}</span>
      <span><b>سورة {s.name}</b><small>{before ? 'محفوظة من قبل' : heldAt ? `أتممت حفظها ${dated(heldAt)}` : 'أتممت حفظها'}{masteredAt && ` · ${before ? 'أتممت تثبيتها' : 'وتثبيتها'} ${dated(masteredAt)}`}</small></span></button>
  }
  // From An-Nas backwards, the order most people memorize in.
  const runs: Surah[][] = []
  for (const s of SURAHS.toReversed()) {
    if (!d.isHeld(s.n) && !d.parts.has(s.n)) continue
    const run = runs.at(-1)
    if (run && d.isHeld(s.n) && d.isHeld(run[0].n) && run.at(-1)!.n === s.n + 1) run.push(s); else runs.push([s])
  }
  return (
    <section className="card">
      <header className="card-head"><h2>سجل الإنجازات</h2></header>
      {!runs.length ? <p className="muted">لا سور محفوظة بعد.</p> : <>
        <div className="pills four" role="group" aria-label="طريقة العرض">
          <button aria-pressed={by === 'surah'} onClick={() => setBy('surah')}>السور</button><button aria-pressed={by === 'juz'} onClick={() => setBy('juz')}>الأجزاء</button>
        </div>
        <div className="log">
          {by === 'surah' ? runs.map((run) => {
            if (run.length === 1) return row(run[0])
            const stars = run.filter(mastered).length
            return (
              <details key={run[0].n}>
                <summary className="win"><span className={`dot ${stars === run.length ? 'mastered' : ''}`}>{stars === run.length ? <Star /> : <Check />}</span>
                  <span><b>من سورة {run[0].name} إلى سورة {run.at(-1)!.name}</b><small>أتممت الحفظ · {surahsText(run.length)}{stars > 0 && ` · المثبتة: ${stars}`}</small></span><ChevronDown /></summary>
                {run.map(row)}
              </details>
            )
          }) : d.juz.map((f, i) => {
            const mine = SURAHS.filter((s) => d.isHeld(s.n) ? s.byJuz[i + 1] : d.parts.get(s.n)?.byJuz[i + 1])
            if (!mine.length) return null
            return (
              <details key={i}>
                <summary className="win"><span className="num">{i + 1}</span>
                  <span><b>الجزء {i + 1}</b><small>{f > 0.999 ? `أتممت الحفظ · ${surahsText(mine.length)}` : `حفظت منه ${Math.min(99, Math.max(1, Math.round(f * 100)))}%`}</small></span><ChevronDown /></summary>
                {mine.map(row)}
              </details>
            )
          })}
        </div>
      </>}
    </section>
  )
}

export function Achievements() {
  const { state, d, act, openSurah } = useStore()
  const month = isoDay().slice(0, 7)
  const left = 604 - d.heldPages, goal = state.user.goal
  const weeks = Math.ceil(left / goal)
  const idle = d.held.map((s) => d.idle(s.n))
  const fresh = idle.filter((n) => n !== null && n < 7).length, mid = idle.filter((n) => n !== null && n >= 7 && n < 14).length, old = idle.length - fresh - mid
  const total = Math.max(1, idle.length)
  const top = SURAHS.filter((s) => d.of(s.n).reviews).sort((a, b) => d.of(b.n).reviews - d.of(a.n).reviews).slice(0, 5)
  const notes = SURAHS.filter((s) => d.of(s.n).note)
  return (
    <>
      <header className="page-head"><h1>إنجازاتي</h1><p>كل سورة تحفظها تُسجّل هنا بتاريخها</p></header>
      <div className="stats three">
        <div><b>{d.wins.filter((w) => w.kind === 'hifz' && w.date.startsWith(month)).length}</b><span>سور هذا الشهر</span></div>
        <div><b>{d.wins.filter((w) => w.kind === 'tathbit').length}</b><span>سور مثبتة</span></div>
        <div className="gold"><b>{d.juz.filter((f) => f > 0.999).length}</b><span>أجزاء كاملة</span></div>
      </div>
      <div className="cols"><div className="col">
        <section className="card">
          <header className="card-head"><h2>متى تختم الحفظ؟</h2></header>
          <Stepper label="صفحات أسبوعياً" value={goal} min={1} max={200} onChange={(n) => act('PATCH', '/me', { goal: n })} />
          <p className="finish">{left < 0.5 ? 'أتممت حفظ القرآن كاملاً، بارك الله لك.' : <>بقي لك {count(Math.round(left), 'صفحة', 'صفحتان', 'صفحات', 'صفحة')}، فتختم بإذن الله في <b>{fmt(addDays(new Date(), weeks * 7), { month: 'long', year: 'numeric' })}</b>.</>}</p>
        </section>
        <section className="card">
          <header className="card-head"><h2>صحة المراجعة</h2></header>
          <div className="bar tall"><i style={{ width: `${(fresh / total) * 100}%` }} /><i className="mid" style={{ width: `${(mid / total) * 100}%` }} /><i className="old" style={{ width: `${(old / total) * 100}%` }} /></div>
          <ul className="legend"><li>خلال أسبوع: {fresh}</li><li className="mid">أسبوع إلى أسبوعين: {mid}</li><li className="old">أسبوعان فأكثر: {old}</li></ul>
        </section>
        <section className="card">
          <header className="card-head"><h2>أيام العمل</h2><span className="tag">آخر 4 أسابيع</span></header>
          <div className="heat">{Array.from({ length: 28 }, (_, i) => { const day = isoDay(addDays(new Date(), i - 27)); return <i key={day} data-on={d.active.has(day) || undefined} title={fmtDay(day)} /> })}</div>
          <p className="muted">يُحتسب اليوم إذا راجعت سورة أو أنجزت مهمة. الأيام المتتالية: {d.streak}</p>
        </section>
      </div><div className="col">
        <Log />
        {top.length > 0 && <section className="card"><header className="card-head"><h2>أكثر السور مراجعة</h2></header>
          {top.map((s) => <button className="win plain" key={s.n} onClick={() => openSurah(s.n)}><b>سورة {s.name}</b><small>{count(d.of(s.n).reviews, 'مرة واحدة', 'مرتان', 'مرات', 'مرة')}</small></button>)}</section>}
        <section className="card">
          <header className="card-head"><h2>دفتر المتشابهات والأخطاء</h2></header>
          <ItemList items={notes} id={(s) => String(s.n)} empty={<p className="muted">افتح أي سورة واكتب مواضع التشابه أو الأخطاء التي تتكرر معك.</p>}>
            {(s) => <button className="win note" onClick={() => openSurah(s.n)}><span><b>سورة {s.name}</b><small><NoteText note={d.of(s.n).note} /></small></span></button>}
          </ItemList>
        </section>
        <section className="card">
          <header className="card-head"><h2>نصائح للحافظ</h2></header>
          <ul className="tips"><li>راجع الصفحة السابقة قبل أن تبدأ الجديدة.</li><li>احفظ من مصحف واحد لتثبت صورة الصفحة في ذهنك.</li><li>اقرأ محفوظك في الصلاة، فهي أقوى مراجعة.</li><li>قليل دائم خير من كثير منقطع.</li><li>سجّل المتشابهات فور ملاحظتها.</li></ul>
        </section>
      </div></div>
    </>
  )
}
