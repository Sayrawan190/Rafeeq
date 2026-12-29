import { useState, type FormEvent } from 'react'
import { MessageSquareText, X } from 'lucide-react'
import { api } from '../api'
import { screenText } from '../report'
import { useStore } from '../store'
import { Modal } from '../ui'

interface Draft { kind: 'complaint' | 'idea'; body: string }
const KEY = 'rafeeq_feedback'
/** What was typed stays on the device until it is sent. */
export const forgetFeedback = () => localStorage.removeItem(KEY)
function kept(): Draft { try { return JSON.parse(localStorage.getItem(KEY)!) ?? { kind: 'complaint', body: '' } } catch { return { kind: 'complaint', body: '' } } }

export function FeedbackButton() {
  const [open, setOpen] = useState(false)
  return <>
    <button className="drawer-link" onClick={() => setOpen(true)}><MessageSquareText />شكاوى واقتراحات</button>
    {open && <FeedbackSheet onClose={() => setOpen(false)} />}
  </>
}

function FeedbackSheet({ onClose }: { onClose: () => void }) {
  const { toast } = useStore()
  const [draft, setDraft] = useState(kept)
  const [busy, setBusy] = useState(false)
  const change = (x: Partial<Draft>) => { const next = { ...draft, ...x }; setDraft(next); localStorage.setItem(KEY, JSON.stringify(next)) }
  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      await api('POST', '/feedback', { ...draft, screen: screenText() })
      forgetFeedback()
      toast('وصلتنا رسالتك، شكراً لك')
      onClose()
    } catch (x) { toast((x as Error).message); setBusy(false) }
  }
  return (
    <Modal kind="sheet" label="شكاوى واقتراحات" onClose={onClose}>
      <span className="grab" />
      <header className="sheet-head"><h2><MessageSquareText strokeWidth={1.6} />شكاوى واقتراحات</h2><div className="sheet-close"><button aria-label="إغلاق" onClick={onClose}><X strokeWidth={3} /></button></div></header>
      <form className="add-task" onSubmit={send}>
        <div className="pills four" role="group" aria-label="النوع">
          <button type="button" aria-pressed={draft.kind === 'complaint'} onClick={() => change({ kind: 'complaint' })}>شكوى</button>
          <button type="button" aria-pressed={draft.kind === 'idea'} onClick={() => change({ kind: 'idea' })}>اقتراح</button>
        </div>
        <textarea className="field message" rows={6} maxLength={2000} value={draft.body} aria-label="رسالتك" placeholder={draft.kind === 'complaint' ? 'ما المشكلة، وأين ظهرت لك؟' : 'ماذا تتمنى أن نضيف أو نغيّر؟'} onChange={(e) => change({ body: e.target.value })} />
        <button className="btn-add" disabled={busy || !draft.body.trim()}>إرسال</button>
        <p className="muted">يصل اسمك ونوع جهازك مع الرسالة، ولا يصل شيء عن حفظك.</p>
      </form>
    </Modal>
  )
}
