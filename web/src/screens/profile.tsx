import { useRef, useState, type MouseEvent } from 'react'
import { LogOut, Moon, Sun, X } from 'lucide-react'
import { api } from '../api'
import { disablePush } from '../device'
import { latinDigits } from '../lib'
import { useStore } from '../store'
import { applyTheme, spread, type Theme } from '../theme'
import { Modal } from '../ui'
import { InstallButton, NotifyButton } from './device'
import { FeedbackButton } from './feedback'
import { readUsername, UsernameRules } from './username'

export function Profile({ onClose, onLogout }: { onClose: () => void; onLogout: () => void }) {
  const { state: { user }, act, toast } = useStore()
  const [name, setName] = useState(user.name)
  const [username, setUsername] = useState(user.username ?? '')
  const [phone, setPhone] = useState(user.phone)
  const [theme, setTheme] = useState<Theme>(user.theme)
  const [naming, setNaming] = useState(false)
  const knob = useRef<HTMLElement>(null)
  const switchTheme = async (e: MouseEvent) => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    const show = (t: Theme) => { setTheme(t); applyTheme(t) }
    // The keyboard presses no point, so there it starts from the knob.
    const r = knob.current!.getBoundingClientRect()
    spread(e.detail ? { x: e.clientX, y: e.clientY } : { x: r.left + r.width / 2, y: r.top + r.height / 2 }, () => show(next))
    if (!(await act('PATCH', '/me', { theme: next }))) show(theme)
  }
  const saveName = async () => {
    const v = name.trim()
    if (!v) return setName(user.name)
    if (v !== user.name && !(await act('PATCH', '/me', { name: v }, 'حُفظ الاسم'))) setName(user.name)
  }
  const saveUsername = async () => {
    const r = readUsername(username)
    if (r.error) { toast(r.error); return setUsername(user.username ?? '') }
    setUsername(r.name)
    if (r.name !== user.username && !(await act('PATCH', '/me', { username: r.name }, 'حُفظ اسم المستخدم'))) setUsername(user.username ?? '')
  }
  const savePhone = async () => {
    const v = latinDigits(phone).replace(/[\s-]/g, '')
    setPhone(v)
    if (v === user.phone) return
    if (!/^(\+?\d{8,15})?$/.test(v)) return toast('رقم الهاتف غير صحيح')
    await act('PATCH', '/me', { phone: v }, 'حُفظ رقم الهاتف')
  }
  const enter = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur() }
  return (
    <Modal kind="drawer" label="الملف الشخصي" onClose={onClose}>
      <header className="drawer-head"><h2>الملف الشخصي</h2><button aria-label="إغلاق" onClick={onClose}><X strokeWidth={1.6} /></button></header>
      <div className="profile-card">
        <label className="profile-field"><span>الاسم</span><input value={name} maxLength={80} autoComplete="name" onChange={(e) => setName(e.target.value)} onBlur={saveName} onKeyDown={enter} /></label>
        <label className="profile-field"><span>اسم المستخدم</span><input className="ltr" value={username} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setUsername(e.target.value)} onFocus={() => setNaming(true)} onBlur={() => { setNaming(false); saveUsername() }} onKeyDown={enter} /></label>
        {naming && <UsernameRules typed={username} />}
        <label className="profile-field"><span>رقم الهاتف</span><input type="tel" className="phone" value={phone} placeholder="05xxxxxxxx" autoComplete="tel" onChange={(e) => setPhone(e.target.value)} onBlur={savePhone} onKeyDown={enter} /></label>
        <h3>المظهر</h3>
        <button className="theme-switch" role="switch" aria-checked={theme === 'dark'} aria-label="الوضع الداكن" onClick={switchTheme}>
          <span>{theme === 'dark' ? 'الوضع الداكن' : 'الوضع الفاتح'}</span>
          <i><em ref={knob}>{theme === 'dark' ? <Moon fill="currentColor" /> : <Sun />}</em></i>
        </button>
      </div>
      <InstallButton />
      <NotifyButton />
      <FeedbackButton />
      <button className="drawer-link" onClick={async () => { await disablePush().catch(() => {}); try { await api('POST', '/auth/logout'); onLogout() } catch (e) { toast((e as Error).message) } }}><LogOut />تسجيل الخروج</button>
      <p className="credit">نص القرآن الكريم من <a href="https://tanzil.net" target="_blank" rel="noreferrer">مشروع تنزيل</a>، وتقسيم الصفحات والأسطر على مصحف المدينة.</p>
    </Modal>
  )
}
