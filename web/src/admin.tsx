import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Bug, ChevronDown, LayoutDashboard, LogOut, MessageSquareText, RefreshCw, Search, Users as UsersIcon } from 'lucide-react'
import { api, ApiError } from './api'
import { count, daysSince, fmt, fmtDay, parseDay } from './lib'
import { go, usePath } from './router'
import { Logo } from './ui'
import './admin.css'

interface Day { day: string; joined: number; active: number; done: number }
interface Overview {
  users: { total: number; today: number; week: number; month: number }; active: { today: number; week: number; month: number }
  uses: { onboarded: number; tasks: number; notify: number; rivals: number }
  feedback: number; errors: number; days: Day[]; size: number; ping: number; uptime: number; memory: number
}
interface Message { id: string; kind: 'complaint' | 'idea'; body: string; device: string; at: string; done: boolean; name: string; username: string | null }
interface Failure {
  key: string; source: 'app' | 'server'; place: string; status: number | null; times: number; users: number; first: string; last: string; fixed: boolean; message: string; detail: string
  people: { name: string | null; username: string | null; device: string; at: string; times: number }[]
}
interface People { total: number; items: { name: string; username: string | null; joined: string; seen: string | null; errors: number }[] }

const time = (iso: string) => { const d = new Date(iso); return `${fmt(d, { day: 'numeric', month: 'long' })}، ${d.toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' })}` }
const daysAgo = (day: string) => { const n = daysSince(day); return n <= 0 ? 'اليوم' : n === 1 ? 'أمس' : n === 2 ? 'قبل يومين' : `قبل ${count(n, '', '', 'أيام', 'يوماً')}` }
const people = (n: number) => count(n, 'مستخدم واحد', 'مستخدمان', 'مستخدمين', 'مستخدماً')
const size = (bytes: number) => bytes > 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`
const running = (s: number) => s < 3600 ? count(Math.max(1, Math.round(s / 60)), 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة') : s < 172800 ? count(Math.round(s / 3600), 'ساعة', 'ساعتين', 'ساعات', 'ساعة') : count(Math.round(s / 86400), 'يوم', 'يومين', 'أيام', 'يوماً')

/** Loads a page's data, again every minute and whenever the window is returned to. A 401 anywhere shows the password again. */
function useLoad<T>(url: string, onOut: () => void) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const latest = useRef(0)
  const run = async (method: string, to: string, body?: unknown) => {
    const n = ++latest.current
    try { const r = await api<T>(method, `/admin${to}`, body); if (n === latest.current) { setData(r); setError('') } }
    catch (e) { if (e instanceof ApiError && e.status === 401) onOut(); else if (n === latest.current) setError((e as Error).message) }
  }
  useEffect(() => {
    const load = () => { if (!document.hidden) run('GET', url) }
    load()
    const t = setInterval(load, 60000)
    document.addEventListener('visibilitychange', load)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', load); latest.current++ }
  }, [url])
  return { data, error, run, again: () => run('GET', url) }
}
const Wait = ({ error, again }: { error: string; again: () => void }) => error
  ? <section className="card retry"><p>{error}</p><button className="btn-small" onClick={again}>حاول مرة أخرى</button></section>
  : <div className="center small"><span className="spinner" role="status" aria-label="جارٍ التحميل" /></div>
/** Shown over old numbers when the last refresh failed. */
const Stale = ({ error }: { error: string }) => error ? <p className="form-error" role="alert">لم تتحدث البيانات: {error}</p> : null

/** One measure over the last 30 days, oldest on the right. The number in the corner is the total, or the day under the pointer. */
function Columns({ title, days, of }: { title: string; days: Day[]; of: (d: Day) => number }) {
  const [at, setAt] = useState<number | null>(null)
  const values = days.map(of), top = Math.max(...values, 1), shown = at === null ? null : days[at]
  return (
    <section className="card chart">
      <header className="card-head"><h2>{title}</h2><span className="chart-now" data-on={shown ? '' : undefined}>{shown ? <>{fmtDay(shown.day)}: <b>{values[at!]}</b></> : 'آخر 30 يوماً'}</span></header>
      <div className="plot" tabIndex={0} role="group" aria-label={`${title}، حرّك بالأسهم`} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
        onKeyDown={(e) => { const step = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0; if (step) { e.preventDefault(); setAt(Math.min(days.length - 1, Math.max(0, (at ?? (step > 0 ? -1 : days.length)) + step))) } }}>
        <span className="plot-top">{top}</span>
        {values.map((v, i) => <span key={days[i].day} data-at={i === at || undefined} onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}><i style={{ height: v ? `max(3px, ${(v / top) * 100}%)` : 0 }} /></span>)}
      </div>
      <footer aria-hidden="true"><small>{fmtDay(days[0].day)}</small><small>اليوم</small></footer>
      <span className="sr-only" role="status">{shown && `${fmtDay(shown.day)}: ${values[at!]}`}</span>
      <div className="sr-only"><table><caption>{title}</caption><tbody>{days.map((d, i) => <tr key={d.day}><th>{fmtDay(d.day)}</th><td>{values[i]}</td></tr>)}</tbody></table></div>
    </section>
  )
}

function Home({ out }: { out: () => void }) {
  const { data: d, error, again } = useLoad<Overview>('/overview', out)
  if (!d) return <Wait error={error} again={again} />
  const uses: [string, number][] = [['أكملوا التسجيل', d.uses.onboarded], ['أضافوا مهمة', d.uses.tasks], ['فعّلوا الإشعارات', d.uses.notify], ['لهم منافس', d.uses.rivals]]
  const share = (n: number) => d.users.total ? Math.round((n / d.users.total) * 100) : 0
  return <>
    <Stale error={error} />
    <div className="stats kpis">
      <div><b>{d.users.total}</b><span>إجمالي المستخدمين</span></div>
      <div><b>{d.users.week}</b><span>جدد خلال 7 أيام</span></div>
      <div><b>{d.active.today}</b><span>نشطون اليوم</span></div>
      <div><b>{d.active.week}</b><span>نشطون خلال 7 أيام</span></div>
    </div>
    <div className="cols todo">
      <button className="card resume" onClick={() => go('/admin/feedback')}><MessageSquareText strokeWidth={1.6} /><span><b>{d.feedback ? `رسائل لم تعالجها: ${d.feedback}` : 'لا رسائل جديدة'}</b><small>شكاوى واقتراحات</small></span></button>
      <button className="card resume" data-bad={d.errors > 0 || undefined} onClick={() => go('/admin/errors')}><Bug strokeWidth={1.6} /><span><b>{d.errors ? `أخطاء لم تُحل: ${d.errors}` : 'لا أخطاء'}</b><small>سجل الأخطاء</small></span></button>
    </div>
    <div className="charts">
      <Columns title="مستخدمون جدد" days={d.days} of={(x) => x.joined} />
      <Columns title="المستخدمون النشطون" days={d.days} of={(x) => x.active} />
      <Columns title="المهام المنجزة" days={d.days} of={(x) => x.done} />
    </div>
    <div className="cols">
      <section className="card"><header className="card-head"><h2>استخدام المزايا</h2></header>
        <ul className="uses">{uses.map(([label, n]) => <li key={label}><span>{label}</span><b>{n} <small>({share(n)}%)</small></b><div className="bar"><i style={{ width: `${share(n)}%` }} /></div></li>)}</ul></section>
      <section className="card"><header className="card-head"><h2>حالة السيرفر</h2></header>
        <ul className="uses plain">
          <li><span>سرعة قاعدة البيانات</span><b dir="ltr">{d.ping} ms</b></li><li><span>حجم قاعدة البيانات</span><b dir="ltr">{size(d.size)}</b></li>
          <li><span>ذاكرة التطبيق</span><b dir="ltr">{size(d.memory)}</b></li><li><span>يعمل منذ</span><b>{running(d.uptime)}</b></li>
          <li><span>نشطون خلال 30 يوماً</span><b>{d.active.month}</b></li><li><span>جدد خلال 30 يوماً</span><b>{d.users.month}</b></li>
        </ul></section>
    </div>
  </>
}

const Who = ({ name, username }: { name: string | null; username: string | null }) => name ? <>{name}{username && <small className="at" dir="ltr">@{username}</small>}</> : <>شخص لم يسجل دخوله</>

function Feedback({ out }: { out: () => void }) {
  const { data, error, run, again } = useLoad<{ items: Message[] }>('/feedback', out)
  const [kind, setKind] = useState<'all' | Message['kind']>('all')
  if (!data) return <Wait error={error} again={again} />
  const list = data.items.filter((m) => kind === 'all' || m.kind === kind)
  return <>
    <Stale error={error} />
    <div className="chips" role="group" aria-label="النوع">{([['all', 'الكل'], ['complaint', 'شكاوى'], ['idea', 'اقتراحات']] as const).map(([k, label]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{label} <small>{data.items.filter((m) => k === 'all' || m.kind === k).length}</small></button>)}</div>
    {!list.length && <p className="card muted">لا رسائل هنا.</p>}
    <div className="board">{list.map((m) => (
      <article className="card message-card" key={m.id} data-done={m.done || undefined}>
        <header className="card-head"><h2><Who {...m} /></h2><span className={`tag ${m.kind === 'complaint' ? 'bad' : ''}`}>{m.kind === 'complaint' ? 'شكوى' : 'اقتراح'}</span></header>
        <p>{m.body}</p>
        <footer className="split"><small>{time(m.at)}<br />{m.device}</small><button className={m.done ? 'link-btn' : 'btn-small'} onClick={() => run('PUT', `/feedback/${m.id}`, { done: !m.done })}>{m.done ? 'إرجاعها' : 'تمت معالجتها'}</button></footer>
      </article>
    ))}</div>
  </>
}

function Errors({ out }: { out: () => void }) {
  const { data, error, run, again } = useLoad<{ items: Failure[] }>('/errors', out)
  const [fixed, setFixed] = useState(false)
  if (!data) return <Wait error={error} again={again} />
  const list = data.items.filter((e) => e.fixed === fixed)
  return <>
    <Stale error={error} />
    <div className="chips" role="group" aria-label="الحالة">{[false, true].map((f) => <button key={String(f)} aria-pressed={fixed === f} onClick={() => setFixed(f)}>{f ? 'تم حلها' : 'لم تُحل'} <small>{data.items.filter((e) => e.fixed === f).length}</small></button>)}</div>
    {!list.length && <p className="card muted">{fixed ? 'لم تعلّم أي خطأ كمحلول بعد.' : 'لا أخطاء، كل شيء يعمل.'}</p>}
    {list.map((e) => (
      <details className="card failure" key={e.key}>
        <summary><span className={`tag ${e.fixed ? '' : 'bad'}`}>{e.source === 'app' ? 'في التطبيق' : 'في السيرفر'}</span>
          <span><b><bdi>{e.message}</bdi></b><small><bdi>{e.place || 'مكان غير معروف'}</bdi> · {count(e.times, 'مرة واحدة', 'مرتان', 'مرات', 'مرة')}{e.users > 0 && ` · ${people(e.users)}`} · آخرها {time(e.last)}</small></span><ChevronDown /></summary>
        <h3>عند من ظهر</h3>
        <ul className="hit">{e.people.map((p, i) => <li key={i}><span><Who {...p} /></span><small>{[p.device, count(p.times, 'مرة واحدة', 'مرتان', 'مرات', 'مرة'), time(p.at)].filter(Boolean).join(' · ')}</small></li>)}</ul>
        {e.detail && <><h3>تفاصيل للمبرمج</h3><pre dir="ltr" tabIndex={0}>{e.detail}</pre></>}
        <footer className="split"><small>أول مرة {time(e.first)}{e.status ? ` · رمز ${e.status}` : ''}</small><button className={e.fixed ? 'link-btn' : 'btn-small'} onClick={() => run('PUT', `/errors/${e.key}`, { fixed: !e.fixed })}>{e.fixed ? 'لم يُحل بعد' : 'تم حله'}</button></footer>
      </details>
    ))}
  </>
}

function Users({ out }: { out: () => void }) {
  const [typed, setTyped] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 300); return () => clearTimeout(t) }, [typed])
  const { data, error, again } = useLoad<People>(`/users?q=${encodeURIComponent(q)}`, out)
  return <>
    <label className="field search"><Search /><input type="search" value={typed} maxLength={80} onChange={(e) => setTyped(e.target.value)} placeholder="ابحث بالاسم أو اسم المستخدم" aria-label="بحث" /></label>
    {!data ? <Wait error={error} again={again} /> : <>
      <Stale error={error} />
      <p className="muted">{data.total > data.items.length ? `أحدث ${data.items.length} من ${data.total}، ابحث لتجد غيرهم` : data.total ? people(data.total) : 'لا أحد بهذا الاسم'}</p>
      <div className="board">{data.items.map((u, i) => (
        <div className="card person" key={u.username ?? i}><span><b>{u.name}</b><small dir="ltr">{u.username ? `@${u.username}` : ''}</small></span>
          <small>سجّل {fmt(parseDay(u.joined), { day: 'numeric', month: 'long', year: 'numeric' })}<br />{u.seen ? `آخر دخول ${daysAgo(u.seen)}` : 'لم يُسجّل له دخول بعد'}</small>
          {u.errors > 0 && <button className="tag bad" onClick={() => go('/admin/errors')}>أخطاء: {u.errors}</button>}</div>
      ))}</div>
    </>}
  </>
}

const PAGES = [
  { path: '/admin', label: 'نظرة عامة', title: 'نظرة عامة', Icon: LayoutDashboard, Page: Home },
  { path: '/admin/feedback', label: 'الرسائل', title: 'شكاوى واقتراحات', Icon: MessageSquareText, Page: Feedback },
  { path: '/admin/errors', label: 'الأخطاء', title: 'سجل الأخطاء', Icon: Bug, Page: Errors },
  { path: '/admin/users', label: 'المستخدمون', title: 'المستخدمون', Icon: UsersIcon, Page: Users },
]

/** Out to the app itself. A real link, because main.tsx picks the app or the dashboard when the page loads. */
const ToApp = ({ children }: { children: ReactNode }) => <a className="to-app" href="/home" aria-label="افتح رفيق الحفظ">{children}</a>

function Login({ onIn }: { onIn: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try { await api('POST', '/admin/login', { password }); onIn() } catch (x) { setError((x as Error).message); setBusy(false) }
  }
  return (
    <main className="screen login"><ToApp><Logo /></ToApp><h1>لوحة التحكم</h1>
      <form onSubmit={send}>
        <label className="field"><input type="password" dir="ltr" value={password} autoFocus autoComplete="current-password" maxLength={200} aria-label="كلمة السر" aria-invalid={!!error} placeholder="كلمة السر" onChange={(e) => { setPassword(e.target.value); setError('') }} /></label>
        <button className="btn-add" disabled={busy || !password}>دخول</button>
        {error && <p className="form-error" role="alert">{error}</p>}
      </form>
    </main>
  )
}

/** The owner's dashboard, at /admin. */
export default function Admin() {
  const path = usePath()
  const [inside, setInside] = useState<boolean | null>(null)
  const [turn, setTurn] = useState(0)
  useEffect(() => { document.title = 'لوحة التحكم · رفيق الحفظ'; api('GET', '/admin/overview').then(() => setInside(true), (e: ApiError) => setInside(e.status !== 401)) }, [])
  if (inside === null) return <div className="center"><span className="spinner" role="status" aria-label="جارٍ التحميل" /></div>
  if (!inside) return <Login onIn={() => setInside(true)} />
  const { title, Page, path: here } = PAGES.find((p) => p.path === path) ?? PAGES[0]
  const out = () => setInside(false)
  const frame = (children: ReactNode) => <main className="screen tabbed">{children}</main>
  return (
    <div className="admin">
      <header className="topbar"><div><b>لوحة التحكم</b><small><ToApp>رفيق الحفظ</ToApp></small></div>
        <button className="square-btn" aria-label="تحديث" onClick={() => setTurn(turn + 1)}><RefreshCw /></button>
        <button className="square-btn" aria-label="خروج" onClick={async () => { try { await api('POST', '/admin/logout'); out() } catch { /* still inside */ } }}><LogOut /></button></header>
      {frame(<><header className="page-head"><h1>{title}</h1></header><Page key={`${here} ${turn}`} out={out} /></>)}
      <nav className="tabbar" aria-label="التنقل"><ToApp><Logo /></ToApp>{PAGES.map(({ path: p, label, Icon }) => <button key={p} aria-current={p === here ? 'page' : undefined} onClick={() => go(p)}><Icon strokeWidth={1.5} />{label}</button>)}</nav>
    </div>
  )
}
