import { useEffect, useRef, useState } from 'react'
import { Copy, Link, Send, Trash2, UserPlus, X } from 'lucide-react'
import { api, type Rival, type Standing, type Standings } from '../api'
import { count, dayIndex, SURAHS } from '../lib'
import { HoldButton, ItemList, Melt } from '../motion'
import { keepShape, readShape } from '../shape'
import { useStore } from '../store'
import { Modal } from '../ui'
import { inviteLink } from './invite'
import { UsernameForm } from './username'

const percent = (p: Standing) => (p.heldPages / 604) * 100
const ROWS: { title: string; rows: [string, (p: Standing) => number][] }[] = [
  { title: 'اليوم', rows: [['صفحات أنجزها', (p) => p.pages.today], ['سور راجعها', (p) => p.reviewedToday]] },
  { title: 'الاستمرار', rows: [['صفحات هذا الأسبوع', (p) => p.pages.week], ['أيام متتالية', (p) => p.streak]] },
  { title: 'في القرآن', rows: [['صفحات محفوظة', (p) => Math.round(p.heldPages)], ['سور محفوظة', (p) => p.surahs], ['سور مثبتة', (p) => p.mastered]] },
]
const ward = (p: Standing) => p.ward.total ? `${p.ward.done} من ${p.ward.total}` : 'لا مهام'
const reading = (p: Standing) => {
  const s = p.lastPage && SURAHS.findLast((x) => x.start <= p.lastPage! && x.end >= p.lastPage!)
  return s ? <>{s.name}<small>صفحة {p.lastPage}</small></> : 'لم يبدأ'
}

function Versus({ me, rival }: { me: Standing; rival: Standing }) {
  return (
    <section className="card versus" aria-label={`أنت و${rival.name}`}>
      <header>
        {[me, rival].map((p, i) => (
          <div key={i}><b>{i ? p.name : 'أنت'}</b><small dir="ltr">@{p.username}</small><strong>{percent(p).toFixed(1)}%</strong><div className="bar"><i style={{ width: `${percent(p)}%` }} /></div></div>
        ))}
      </header>
      {ROWS.map(({ title, rows }, i) => (
        <div key={title}>
          <h2>{title}</h2>
          {i === 0 && <div className="vs-row"><span>{ward(me)}</span><small>ورد اليوم</small><span>{ward(rival)}</span></div>}
          {rows.map(([label, of]) => {
            const a = of(me), b = of(rival)
            return <div className="vs-row" key={label}><b data-ahead={a > b || undefined}>{a}</b><small>{label}</small><b data-ahead={b > a || undefined}>{b}</b></div>
          })}
          {i === 2 && <div className="vs-row"><span>{reading(me)}</span><small>آخر موضع قراءة</small><span>{reading(rival)}</span></div>}
        </div>
      ))}
    </section>
  )
}

// Stand-ins of the same size, turned grey while the real ones load.
const BONE: Rival = { username: 'rafeeq_00', name: 'منافسك', lastPage: 582, ward: { done: 1, total: 2 }, pages: { today: 10, week: 10 }, reviewedToday: 10, streak: 10, surahs: 10, mastered: 10, heldPages: 60,
  duel: { mine: 10, theirs: 10, last: null, wins: 1, losses: 1 } }

const points = (n: number) => count(n, 'نقطة واحدة', 'نقطتين', 'نقاط', 'نقطة')
function Challenge({ rival }: { rival: Rival }) {
  const { mine, theirs, last, wins, losses } = rival.duel
  const left = 6 - dayIndex()
  return (
    <section className="week-card duel">
      <header><h2>تحدي الأسبوع</h2><span>{left ? `باقي ${count(left, 'يوم', 'يومان', 'أيام', 'يوماً')}` : 'آخر يوم'}</span></header>
      <div className="duel-score">
        <div><small>أنت</small><b data-ahead={mine > theirs || undefined}>{mine}</b><small>مرات الفوز: {wins}</small></div>
        <div><small>{rival.name}</small><b data-ahead={theirs > mine || undefined}>{theirs}</b><small>مرات الفوز: {losses}</small></div>
      </div>
      <p><b>{mine === theirs ? (mine ? 'أنتما متعادلان' : 'لم يبدأ أحد بعد، اسبق أنت') : `الصدارة ${mine > theirs ? 'لك' : `عند ${rival.name}`} بفارق ${points(Math.abs(mine - theirs))}`}</b></p>
      {last && <p>الأسبوع الماضي: {last.mine === last.theirs ? `تعادل، ${last.mine} مقابل ${last.theirs}` : `الفوز ${last.mine > last.theirs ? 'لك' : `من نصيب ${rival.name}`}، ${Math.max(last.mine, last.theirs)} مقابل ${Math.min(last.mine, last.theirs)}`}</p>}
      <small>كل صفحة تنجزها من جدولك: 4 نقاط للحفظ، ونقطتان للتثبيت، ونقطة للمراجعة. يبدأ تحدٍ جديد كل سبت.</small>
    </section>
  )
}

function Invite({ link, setLink }: { link: string; setLink: (link: string) => void }) {
  const { toast } = useStore()
  const make = async () => { try { setLink(inviteLink((await api<{ token: string }>('POST', '/invites')).token)) } catch (e) { toast((e as Error).message) } }
  const copy = async () => { try { await navigator.clipboard.writeText(link); toast('نُسخ الرابط') } catch { toast('لم يُنسخ الرابط، انسخه يدوياً') } }
  if (!link) return <button className="btn-line invite-btn" onClick={make}><Link />ادعُ صاحبك برابط</button>
  const text = `تعال نتنافس في حفظ القرآن على رفيق الحفظ:
${link}`
  return (
    <div className="invite">
      <input className="field" dir="ltr" readOnly value={link} aria-label="رابط الدعوة" onFocus={(e) => e.target.select()} />
      <div className="two"><a className="btn-add" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><Send />واتساب</a><button className="btn-line" onClick={copy}><Copy />نسخ</button></div>
      <small>صالح 7 أيام. كل من يفتحه ويقبل يرى تقدمك، فأرسله لمن تعرف.</small>
    </div>
  )
}

/** Shown until there is someone to compete with. */
const Nobody = ({ asked = [] }: { asked?: string[] }) => (
  <section className="card"><p>لا منافسين عندك بعد. اضغط «أضف منافساً» بالأعلى، وادعُ صاحبك باسمه أو برابط.</p>
    {asked.length > 0 && <p className="muted">بانتظار قبول: <span dir="ltr">{asked.map((n) => `@${n}`).join(', ')}</span></p>}</section>
)

export function Compete() {
  const { state, act, toast } = useStore()
  const [data, setData] = useState<Standings | null>(null)
  const [error, setError] = useState('')
  const [picked, setPicked] = useState('')
  const [adding, setAdding] = useState(false)
  // Kept here, so closing the sheet loses neither.
  const typed = useRef('')
  const [link, setLink] = useState('')
  const [bones] = useState(() => readShape()?.rivals)
  const load = () => { setError(''); api<Standings>('GET', '/rivals').then(setData, (e: Error) => setError(e.message)) }
  useEffect(() => {
    load()
    // Coming back to the app shows what the others did meanwhile.
    const seen = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  }, [])
  // Keeps the number on the tab in step with the requests shown here.
  useEffect(() => { if (data) keepShape({ rivals: !data.rivals.length ? 'none' : data.rivals[0].duel.last ? 'last' : 'new' }) }, [data])
  useEffect(() => { if (data && data.incoming.length !== state.requests) act('GET', '/state') }, [data])
  const send = async (method: string, username: string) => {
    try { setData(await api<Standings>(method, `/rivals/${username}`)); return true } catch (e) { toast((e as Error).message); return false }
  }
  const rival = data?.rivals.find((r) => r.username === picked) ?? data?.rivals[0]
  return (
    <>
      <header className="page-head with-btn"><div><h1>تنافس</h1><p>«وَفِي ذَٰلِكَ فَلْيَتَنَافَسِ الْمُتَنَافِسُونَ»</p></div>
        <button className="btn-small with-icon" onClick={() => setAdding(true)}><UserPlus />أضف منافساً</button></header>
      {error && !data ? <section className="card retry"><p>{error}</p><button className="btn-small" onClick={load}>حاول مرة أخرى</button></section> : (
        <Melt ready={!!data} bones={bones && bones !== 'none' ? <><Challenge rival={bones === 'new' ? BONE : { ...BONE, duel: { ...BONE.duel, last: BONE.duel } }} /><Versus me={BONE} rival={BONE} /><span className="remove-rival" /></> : <Nobody />}>
          {data && <>
            {data.incoming.length > 0 && (
              <section className="card late-card">
                <header className="card-head"><h2>طلبات التنافس</h2><span className="tag gold">{data.incoming.length}</span></header>
                <ItemList items={data.incoming} id={(r) => r.username}>{(r) => (
                  <div className="request"><span><b>{r.name}</b><small dir="ltr">@{r.username}</small></span>
                    <button className="btn-small" onClick={async () => { if (await send('PUT', r.username)) setPicked(r.username) }}>قبول</button><button className="link-btn" onClick={() => send('DELETE', r.username)}>رفض</button></div>
                )}</ItemList>
                <p className="muted">إذا قبلت يرى كل منكما تقدم الآخر.</p>
              </section>
            )}
            {data.rivals.length > 1 && (
              <div className="chips" role="group" aria-label="المنافسون">{data.rivals.map((r) => <button key={r.username} aria-pressed={r === rival} onClick={() => setPicked(r.username)}>{r.name}</button>)}</div>
            )}
            {rival ? <>
              <Challenge rival={rival} />
              <Versus me={data.me} rival={rival} />
              <HoldButton key={rival.username} className="remove-rival" ask={`حذف ${rival.name} من القائمة ومحو سجل تحدياتكما؟`} onConfirm={() => send('DELETE', rival.username)}><Trash2 />اضغط مطولاً لحذف {rival.name} وسجل تحدياتكما</HoldButton>
            </> : <Nobody asked={data.outgoing} />}
          </>}
        </Melt>
      )}
      {adding && (
        <Modal kind="sheet" label="أضف منافساً" onClose={() => setAdding(false)}>
          <span className="grab" />
          <header className="sheet-head"><h2><UserPlus strokeWidth={1.6} />أضف منافساً</h2><div className="sheet-close"><button aria-label="إغلاق" onClick={() => setAdding(false)}><X strokeWidth={3} /></button></div></header>
          <UsernameForm label="اسم المستخدم للمنافس" button="إرسال طلب" draft={typed} submit={async (name) => {
            const next = await api<Standings>('PUT', `/rivals/${name}`)
            setData(next)
            // They had asked already, so it starts at once.
            if (next.rivals.some((r) => r.username === name)) { setPicked(name); setAdding(false) } else toast('أُرسل الطلب')
          }} />
          {data && <div className="asked"><ItemList items={data.outgoing} id={(name) => name}>{(name) => <div className="request"><span><b dir="ltr">@{name}</b><small>بانتظار القبول</small></span><button className="link-btn" onClick={() => send('DELETE', name)}>إلغاء</button></div>}</ItemList></div>}
          <Invite link={link} setLink={setLink} />
          <p className="muted">اسمك الذي يضيفك به أصحابك: <b dir="ltr">@{state.user.username}</b></p>
        </Modal>
      )}
    </>
  )
}
