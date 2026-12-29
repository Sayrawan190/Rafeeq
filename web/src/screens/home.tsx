import { useRef, useState } from 'react'
import { BookOpen, ChevronLeft, ChevronRight } from 'lucide-react'
import ayat from '../../../shared/daily-ayat.json'
import { ago, dayIndex, DAYS, isoDay, SURAHS } from '../lib'
import { ItemList, Trail } from '../motion'
import { go } from '../router'
import { useStore } from '../store'
import { HeldSheet } from './held-picker'
import { TaskRow, TaskSheet } from './schedule'
import { showLate } from './surahs'

const HADITHS: [string, string][] = [
  ['خيركم من تعلم القرآن وعلمه', 'رواه البخاري'],
  ['الماهر بالقرآن مع السفرة الكرام البررة، والذي يقرأ القرآن ويتتعتع فيه وهو عليه شاق له أجران', 'متفق عليه'],
  ['اقرؤوا القرآن فإنه يأتي يوم القيامة شفيعاً لأصحابه', 'رواه مسلم'],
  ['تعاهدوا هذا القرآن، فوالذي نفس محمد بيده لهو أشد تفلتاً من الإبل في عقلها', 'رواه مسلم'],
  ['من قرأ حرفاً من كتاب الله فله به حسنة، والحسنة بعشر أمثالها', 'رواه الترمذي'],
  ['إن الله يرفع بهذا الكتاب أقواماً ويضع به آخرين', 'رواه مسلم'],
  ['إنما مثل صاحب القرآن كمثل صاحب الإبل المعقلة، إن عاهد عليها أمسكها، وإن أطلقها ذهبت', 'متفق عليه'],
  ['مثل المؤمن الذي يقرأ القرآن مثل الأترجة، ريحها طيب وطعمها طيب', 'متفق عليه'],
  ['لا حسد إلا في اثنتين: رجل آتاه الله القرآن فهو يقوم به آناء الليل وآناء النهار، ورجل آتاه الله مالاً فهو ينفقه آناء الليل وآناء النهار', 'متفق عليه'],
  ['أفلا يغدو أحدكم إلى المسجد فيعلم أو يقرأ آيتين من كتاب الله عز وجل خير له من ناقتين، وثلاث خير له من ثلاث', 'رواه مسلم'],
]
const QUOTES = ayat.flatMap((a, i) => [
  { kind: 'آية اليوم', text: a.text, src: `سورة ${SURAHS[a.surah - 1].name}، الآية ${a.ayah}`, quran: true },
  { kind: 'حديث اليوم', text: `«${HADITHS[i][0]}»`, src: HADITHS[i][1], quran: false },
])

function Quote() {
  const [shift, setShift] = useState(0)
  const n = QUOTES.length, day = Math.floor(Date.now() / 864e5)
  const q = QUOTES[(((day + shift) % n) + n) % n]
  return (
    <section className="quote">
      <h2>{q.kind}</h2>
      <p className={q.quran ? 'quran' : ''}>{q.text}</p>
      <footer><button aria-label="السابق" onClick={() => setShift(shift - 1)}><ChevronRight /></button><span>{q.src}</span><button aria-label="التالي" onClick={() => setShift(shift + 1)}><ChevronLeft /></button></footer>
    </section>
  )
}

export function Home() {
  const { state, d, act, openSurah, openAdd } = useStore()
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const today = dayIndex()
  const tasks = state.tasks.filter((t) => t.day === today)
  const opened = state.tasks.find((t) => t.id === open)
  const finished = tasks.filter((t) => t.done).length
  // Kept after the last late surah is reviewed, to say so.
  const hadLate = useRef(false)
  if (d.late.length) hadLate.current = true
  const pct = (d.heldPages / 604) * 100
  const last = d.wins.find((w) => w.kind === 'hifz')
  const lastPage = state.user.lastPage
  const lastSurah = lastPage && SURAHS.findLast((s) => s.start <= lastPage && s.end >= lastPage)
  return (
    <>
      <h1 className="sr-only">الرئيسية</h1>
      {/* .cols and .col only exist on wide screens, see styles.css. */}
      <div className="cols even"><Quote /><div className="col">
        {lastPage && lastSurah && <button className="card resume" onClick={() => go(`/read/${lastPage}`)}><BookOpen strokeWidth={1.6} /><span><b>أكمل القراءة</b><small>سورة {lastSurah.name} · صفحة {lastPage}</small></span><ChevronLeft /></button>}
        {!d.heldPages && !state.tasks.length && (
          <section className="card start"><h2>ابدأ من هنا</h2><p>حدّد السور التي تحفظها، ثم ضع جدولك الأسبوعي.</p>
            <div className="two"><button className="btn-add" onClick={() => setAdding(true)}>حدّد محفوظك</button>
              <button className="btn-line" onClick={() => act('POST', '/setup', { surahs: SURAHS.filter((s) => s.juz === 30).map((s) => s.n), parts: [] }, 'حُدّد جزء عمّ محفوظاً')}>أحفظ جزء عمّ كاملاً</button></div></section>
        )}
        <div className="stats">
          <div><b>{d.held.length}</b><span>سورة محفوظة</span></div>
          <div><b>{d.held.filter((s) => d.of(s.n).status === 'mastered').length}</b><span>سورة مثبتة</span></div>
          <div><b>{Math.round(d.heldPages)}</b><span>صفحة من 604</span></div>
          <div className="gold"><b>{d.streak}</b><span>أيام متتالية</span></div>
        </div>
      </div></div>
      <div className="cols"><div className="col">
        <section className="card">
          <header className="card-head"><h2>ورد اليوم</h2><button className="tag" onClick={() => go('/schedule')}>{DAYS[today]}</button></header>
          {tasks.length > 1 && tasks.length <= 12 && <Trail total={tasks.length} done={finished} label={`أنجزت ${finished} من ${tasks.length}`} />}
          <ItemList items={tasks} id={(t) => t.id} empty={<div className="split"><p className="muted">لا مهام لليوم.</p><button className="btn-small" onClick={() => openAdd({ date: isoDay() })}>أضف مهمة</button></div>}>{(t) => <TaskRow task={t} onOpen={() => setOpen(t.id)} />}</ItemList>
        </section>
        {hadLate.current && (
          <section className="card late-card">
            <header className="card-head"><h2>حان وقت المراجعة</h2>{d.late.length > 0 && <span className="tag gold">{d.late.length}</span>}</header>
            <ItemList items={d.late.slice(0, 5)} id={(s) => String(s.n)} empty={<p className="muted">راجعت كل ما حان وقته، ثبّت الله حفظك.</p>}>{(s) => (
              <div className="late-row"><button onClick={() => openSurah(s.n)}><b>سورة {s.name}</b><small>{ago(d.idle(s.n))}</small></button>
                <button className="btn-small" onClick={() => act('POST', `/progress/${s.n}/review`, undefined, `سُجّلت مراجعة سورة ${s.name}`)}>راجعتها</button></div>
            )}</ItemList>
            {d.late.length > 5 && <button className="more" onClick={showLate}>عرض الكل</button>}
          </section>
        )}
      </div><div className="col">
        <section className="card">
          <header className="card-head"><h2>تقدمك في المصحف</h2><b className="pct">{pct.toFixed(1)}%</b></header>
          <div className="bar"><i style={{ width: `${pct}%` }} /></div>
          <div className="juz">{d.juz.map((f, i) => <div key={i} data-full={f > 0.55 || undefined} title={`الجزء ${i + 1}: ${Math.round(f * 100)}%`}><i style={{ height: `${f * 100}%` }} /><span>{i + 1}</span></div>)}</div>
          <p className="muted">كل مربع جزء، وارتفاع اللون يبيّن كم حفظت منه.</p>
        </section>
        {last && <button className="card resume" onClick={() => go('/achievements')}><span><small>آخر إنجاز</small><b>سورة {last.surah.name}</b></span><ChevronLeft /></button>}
      </div></div>
      {adding && <HeldSheet onClose={() => setAdding(false)} />}
      {opened && <TaskSheet task={opened} onClose={() => setOpen(null)} />}
    </>
  )
}
