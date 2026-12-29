import { useEffect, useLayoutEffect, useState } from 'react'
import { BookOpen, CalendarDays, FileCheck, House, Trophy, User } from 'lucide-react'
import { api, ApiError, type State } from './api'
import { syncPush } from './device'
import { derive, fmt, hijri } from './lib'
import { ElasticPage } from './motion'
import { go, usePath } from './router'
import { boneState, keepShape, shape, shapeOf } from './shape'
import { Provider, useStore, useStoreValue, type Store } from './store'
import { applyTheme } from './theme'
import { Logo, Toast } from './ui'
import { Splash } from './screens/auth'
import { AddSheet, forgetDraft } from './screens/add'
import { forgetFeedback } from './screens/feedback'
import { Home } from './screens/home'
import { Surahs, SurahSheet } from './screens/surahs'
import { Reader } from './screens/reader'
import { History } from './screens/history'
import { Schedule } from './screens/schedule'
import { Achievements } from './screens/achievements'
import { Compete } from './screens/compete'
import { Profile } from './screens/profile'
import { ChooseHeld } from './screens/held-picker'
import { InviteSheet, pendingInvite } from './screens/invite'
import { ChooseUsername } from './screens/username'

const TABS = [
  { path: '/home', label: 'الرئيسية', Icon: House },
  { path: '/surahs', label: 'السور', Icon: BookOpen },
  { path: '/schedule', label: 'جدولي', Icon: CalendarDays },
  { path: '/compete', label: 'تنافس', Icon: Trophy },
  { path: '/achievements', label: 'إنجازاتي', Icon: FileCheck },
]

/** The bars and the open page. `boot`: drawn before there is data, when pages that load their own are left empty. */
function Layout({ path, boot }: { path: string; boot?: boolean }) {
  const { state, openProfile } = useStore()
  const reading = path.match(/^\/read\/(\d+)$/)
  if (reading) return <Reader page={Math.min(604, Math.max(1, Number(reading[1])))} />
  const page = path === '/surahs' ? <Surahs /> : path === '/schedule' ? <Schedule /> : path === '/history' ? !boot && <History /> : path === '/compete' ? !boot && <Compete /> : path === '/achievements' ? <Achievements /> : <Home />
  return (
    <>
      <header className="topbar">
        <div><b>أهلاً {state.user.name.split(' ')[0]}</b><small>{fmt(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })} · {hijri()}</small></div>
        <button className="square-btn" aria-label="الملف الشخصي" onClick={openProfile}><User /></button>
      </header>
      <ElasticPage>{page}</ElasticPage>
      <nav className="tabbar" aria-label="التنقل">
        <Logo />
        {TABS.map(({ path: p, label, Icon }) => (
          <button key={p} aria-current={(path === '/history' ? '/schedule' : path) === p ? 'page' : undefined} onClick={() => go(p)}><Icon strokeWidth={1.5} />{label}{p === '/compete' && state.requests > 0 && <em aria-label={`طلبات جديدة: ${state.requests}`}>{state.requests}</em>}</button>
        ))}
      </nav>
    </>
  )
}

const bone: Store | null = shape && ((state) => ({ state, d: derive(state), act: async () => false, toast() {}, openSurah() {}, openProfile() {}, openAdd() {} }))(boneState(shape))
/** For someone who was signed in here last time: their page in grey until the data is in, then it melts off the real one. */
function Shell({ store, path, out, onGone }: { store: Store; path: string; out: boolean; onGone: () => void }) {
  return (
    <div className="shell bones" inert data-out={out || undefined} onAnimationEnd={(e) => { if (out && e.target === e.currentTarget) onGone() }}>
      <Provider value={store}><Layout path={path} boot /></Provider>
    </div>
  )
}

/** Whose unfinished drafts are on this device. They survive an expired session, but not another person signing in. */
const OWNER = 'rafeeq_owner'
const forget = () => { forgetDraft(); forgetFeedback(); localStorage.removeItem(OWNER) }

export function App() {
  const path = usePath()
  const [state, setState] = useState<State | null>(null)
  const [boot, setBoot] = useState<'loading' | 'ready' | string>('loading')
  const [shell, setShell] = useState(!!bone)
  const [first] = useState(path)
  const [invite, setInvite] = useState(pendingInvite)
  const { value, message, surah, closeSurah, profile, closeProfile, adding, closeAdd } = useStoreValue(state, setState)

  const load = () => {
    setBoot('loading')
    api('GET', '/state').then((s) => { setState(s); setBoot('ready') })
      .catch((e: ApiError) => setBoot(e.status === 401 ? 'ready' : e.message))
  }
  useEffect(load, [])

  const signedIn = !!state
  useEffect(() => {
    if (boot !== 'ready') return
    if (signedIn && path === '/') go('/home', true)
    if (!signedIn && path !== '/') go('/', true)
  }, [boot, signedIn, path])

  useEffect(() => { if (signedIn) syncPush().catch(() => { /* tried again on the next start */ }) }, [signedIn])

  const theme = state?.user.theme ?? 'light'
  useLayoutEffect(() => {
    if (boot === 'ready') applyTheme(theme, signedIn); else if (shape) applyTheme(shape.theme)
  }, [boot, theme, signedIn])
  useEffect(() => {
    if (boot === 'ready' && !state) keepShape(null)
    if (state && localStorage.getItem(OWNER) !== state.user.id) { forget(); localStorage.setItem(OWNER, state.user.id) }
    if (state?.user.onboarded) keepShape(shapeOf(state))
  }, [boot, state])

  const screen = () => {
    if (boot === 'loading') return shell ? <span className="sr-only" role="status">جارٍ التحميل</span> : <div className="center"><span className="spinner" role="status" aria-label="جارٍ التحميل" /></div>
    if (boot !== 'ready') return <div className="center"><p>{boot}</p><button className="btn-main narrow" onClick={load}>حاول مرة أخرى</button></div>

    if (!value) return <Splash />
    if (!value.state.user.username) return <ChooseUsername onDone={setState} />
    if (!value.state.user.onboarded) return <Provider value={value}><ChooseHeld /><Toast message={message} /></Provider>

    return (
      <Provider value={value}>
        <Layout path={path} />
        {surah !== null && <SurahSheet n={surah} onClose={closeSurah} />}
        {profile && <Profile onClose={closeProfile} onLogout={() => { closeProfile(); forget(); setState(null) }} />}
        {adding && <AddSheet {...adding} onClose={closeAdd} />}
        {invite && <InviteSheet token={invite} onClose={() => setInvite(null)} />}
        <Toast message={message} />
      </Provider>
    )
  }
  return <>{screen()}{shell && bone && <Shell store={bone} path={first === '/' ? '/home' : first} out={boot !== 'loading'} onGone={() => setShell(false)} />}</>
}
