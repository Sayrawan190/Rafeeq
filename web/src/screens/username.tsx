import { useState, type FormEvent, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { api, type State } from '../api'
import { latinDigits } from '../lib'
import { Trail } from '../motion'

const clean = (typed: string) => latinDigits(typed).trim().replace(/^@/, '').toLowerCase()
/** Cleans a typed username, and says what is wrong with it, if anything. */
export function readUsername(typed: string) {
  const name = clean(typed)
  const error = !/^[a-z0-9_]*$/.test(name) ? 'اكتبه بحروف إنجليزية ومن غير مسافات'
    : name.length < 3 ? 'الاسم قصير، زده قليلاً'
    : name.length > 20 ? 'الاسم طويل، اختصره قليلاً' : ''
  return { name, error }
}

/** The same conditions, ticked off while typing. */
export function UsernameRules({ typed }: { typed: string }) {
  const name = clean(typed), n = name.length
  const rules: [string, boolean, boolean][] = [
    ['حروف إنجليزية أو أرقام أو _ من غير مسافات', /^[a-z0-9_]+$/.test(name), n > 0],
    ['3 أحرف على الأقل', n >= 3, false],
    ['20 حرفاً على الأكثر', n > 0 && n <= 20, n > 20],
  ]
  return <ul className="rules">{rules.map(([text, ok, broken]) => <li key={text} data-ok={ok || undefined} data-bad={(!ok && broken) || undefined}><i><Check strokeWidth={4} /></i>{text}<span className="sr-only">{ok ? '، تحقق' : '، لم يتحقق'}</span></li>)}</ul>
}

export function UsernameForm({ label, button, submit, rules, draft, children }: { label: string; button: string; submit: (name: string) => Promise<void>; rules?: boolean; /** Outlives the form, so closing its sheet keeps what was typed. */ draft?: { current: string }; children?: ReactNode }) {
  const [typed, show] = useState(draft?.current ?? '')
  const setTyped = (v: string) => { show(v); if (draft) draft.current = v }
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const r = readUsername(typed)
    if (r.error) return setError(r.error)
    setBusy(true)
    try { await submit(r.name); setTyped('') } catch (x) { setError((x as Error).message) }
    setBusy(false)
  }
  return (
    <form className="username-form" onSubmit={send}>
      <label className="field"><span aria-hidden="true">@</span><input value={typed} onChange={(e) => { setTyped(e.target.value); setError('') }} aria-label={label} aria-invalid={!!error}
        placeholder="abdullah_7" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></label>
      {rules && <UsernameRules typed={typed} />}
      <button className="btn-add" disabled={busy}>{button}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
      {children}
    </form>
  )
}

/** Shown once, before anything else, until the user has a username. */
export function ChooseUsername({ onDone }: { onDone: (s: State) => void }) {
  return (
    <main className="screen choose">
      <Trail total={2} done={0} next label="الخطوة 1 من 2" />
      <h1>اختر اسم المستخدم</h1>
      <p>اكتبه بالإنجليزية. به يجدك أصحابك في «تنافس»، ولا يرى تقدمك إلا من تقبله.</p>
      <UsernameForm label="اسم المستخدم" button="متابعة" rules submit={async (username) => onDone(await api('PATCH', '/me', { username }))} />
    </main>
  )
}
