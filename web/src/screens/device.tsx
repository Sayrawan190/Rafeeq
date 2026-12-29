import { useState } from 'react'
import { BellRing, Download, Ellipsis, EllipsisVertical, Share, SquarePlus, X } from 'lucide-react'
import type { NotifyType } from '../api'
import { disablePush, enablePush, installDirectly, isApple, markInstalled, standalone, useInstallable, usePush } from '../device'
import { useStore } from '../store'
import { Modal, Select } from '../ui'

const Head = ({ title, onClose }: { title: string; onClose: () => void }) => (
  <><span className="grab" /><header className="sheet-head"><h2>{title}</h2><div className="sheet-close"><button aria-label="إغلاق" onClick={onClose}><X strokeWidth={3} /></button></div></header></>
)

export function InstallButton() {
  const show = useInstallable()
  const [steps, setSteps] = useState(false)
  if (!show && !steps) return null
  return <>
    {show && <button className="drawer-link" onClick={async () => { if (!(await installDirectly())) setSteps(true) }}><Download />أضف التطبيق لشاشتك</button>}
    {steps && <InstallSteps onClose={() => setSteps(false)} />}
  </>
}

/** Apple lets no site add itself, so this shows where the button is. */
function InstallSteps({ onClose }: { onClose: () => void }) {
  return (
    <Modal kind="sheet" label="أضف التطبيق لشاشتك" onClose={onClose}>
      <Head title="أضف التطبيق لشاشتك" onClose={onClose} />
      <ol className="steps-list">
        {isApple ? <>
          <li><span>اضغط زر المشاركة <i><Share /></i> في شريط المتصفح<small>إذا لم تجده فاضغط <i><Ellipsis /></i> أولاً</small></span></li>
          <li><span>انزل واختر «إضافة إلى الشاشة الرئيسية» <i><SquarePlus /></i></span></li>
          <li><span>اضغط «إضافة» في الأعلى</span></li>
        </> : <>
          <li><span>افتح قائمة المتصفح <i><EllipsisVertical /></i></span></li>
          <li><span>اختر «إضافة إلى الشاشة الرئيسية» أو «تثبيت التطبيق» <i><SquarePlus /></i></span></li>
          <li><span>اضغط «إضافة» أو «تثبيت»</span></li>
        </>}
      </ol>
      <p className="muted">بعدها افتح التطبيق من أيقونته. قد يطلب منك الدخول مرة أخرى.</p>
      <button className="btn-add" onClick={() => { markInstalled(); onClose() }}>أضفته</button>
    </Modal>
  )
}

const KINDS: [NotifyType, string, string][] = [
  ['ward', 'ورد اليوم', 'إذا بقي منه شيء'],
  ['review', 'المراجعة', 'سور مضى عليها أسبوعان'],
  ['rival', 'طلبات التنافس', 'طلب جديد أو قبول طلبك'],
  ['duel', 'نتيجة التحدي', 'كل سبت'],
  ['lead', 'انقلاب النتيجة', 'إذا سبقك منافسك'],
]
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'صباحاً' : 'مساءً'}`
const Switch = ({ on, label, hint, disabled, onChange }: { on: boolean; label: string; hint?: string; disabled?: boolean; onChange: () => void }) => (
  <button type="button" className="switch-row" role="switch" aria-checked={on} disabled={disabled} onClick={onChange}><span><b>{label}</b>{hint && <small>{hint}</small>}</span><i><em /></i></button>
)

export function NotifyButton() {
  const [open, setOpen] = useState(false)
  return <>
    <button className="drawer-link" onClick={() => setOpen(true)}><BellRing />الإشعارات</button>
    {open && <NotifySheet onClose={() => setOpen(false)} />}
  </>
}

function NotifySheet({ onClose }: { onClose: () => void }) {
  const { state: { user }, act, toast } = useStore()
  const push = usePush()
  const [busy, setBusy] = useState(false)
  const toggle = async () => {
    setBusy(true)
    try { await (push === 'on' ? disablePush() : enablePush()) } catch (e) { console.error(e); toast('لم تتغيّر الإشعارات، حاول مرة أخرى') }
    setBusy(false)
  }
  const flip = (t: NotifyType) => act('PATCH', '/me', { notifyOff: user.notifyOff.includes(t) ? user.notifyOff.filter((x) => x !== t) : [...user.notifyOff, t] })
  return (
    <Modal kind="sheet" label="الإشعارات" onClose={onClose}>
      <Head title="الإشعارات" onClose={onClose} />
      {push === 'install-first' ? <p>على الآيفون تصل الإشعارات للتطبيق المضاف إلى الشاشة الرئيسية فقط. أضفه من الملف الشخصي، ثم افتحه من أيقونته وفعّلها من هنا.</p>
        : push === 'unsupported' ? <p>هذا المتصفح لا يدعم الإشعارات. {isApple ? 'حدّث نظام جهازك إلى iOS 16.4 أو أحدث.' : 'جرّب Chrome.'}</p>
        : push === 'blocked' ? <p>الإشعارات محظورة لهذا التطبيق. اسمح بها من إعدادات {standalone ? 'الجهاز' : 'المتصفح'}، ثم افتح التطبيق من جديد.</p>
        : <Switch on={push === 'on'} label="الإشعارات على هذا الجهاز" disabled={busy} onChange={toggle} />}
      {push === 'on' && <>
        <div className="switches">{KINDS.map(([t, label, hint]) => <Switch key={t} on={!user.notifyOff.includes(t)} label={label} hint={hint} onChange={() => flip(t)} />)}</div>
        <div><span className="mini-label green">وقت تذكير الورد والمراجعة</span>
          <Select label="وقت التذكير" value={user.remindHour} onChange={(remindHour) => act('PATCH', '/me', { remindHour })} options={Array.from({ length: 24 }, (_, h) => ({ value: h, label: hourLabel(h) }))} /></div>
      </>}
    </Modal>
  )
}
