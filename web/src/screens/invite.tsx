import { useEffect, useState } from 'react'
import { Trophy, X } from 'lucide-react'
import { api, ApiError, type Standings } from '../api'
import { go } from '../router'
import { useStore } from '../store'
import { Modal } from '../ui'

// An opened invite link waits here while its reader signs in and picks a username.
const KEY = 'rafeeq_invite'
const opened = location.pathname.match(/^\/invite\/([\w-]{43})$/)
if (opened) { localStorage.setItem(KEY, opened[1]); history.replaceState(null, '', '/') }
export const pendingInvite = () => localStorage.getItem(KEY)
export const inviteLink = (token: string) => `${location.origin}/invite/${token}`

export function InviteSheet({ token, onClose }: { token: string; onClose: () => void }) {
  const { act, toast } = useStore()
  const [from, setFrom] = useState<{ name: string; username: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const close = () => { localStorage.removeItem(KEY); onClose() }
  const failed = (e: ApiError) => {
    toast(e.message)
    // A lost connection keeps the invite for the next visit; a dead link is forgotten.
    if (e.status === 400 || e.status === 404) close(); else onClose()
  }
  useEffect(() => { api<{ name: string; username: string }>('GET', `/invites/${token}`).then(setFrom, failed) }, [])
  if (!from) return null
  const accept = async () => {
    setBusy(true)
    try {
      await api<Standings>('POST', `/invites/${token}/accept`)
      close()
      act('GET', '/state')
      go('/compete')
    } catch (e) { failed(e as ApiError) }
  }
  return (
    <Modal kind="sheet" label="دعوة تنافس" onClose={close}>
      <span className="grab" />
      <header className="sheet-head"><h2><Trophy strokeWidth={1.6} />دعوة تنافس</h2><div className="sheet-close"><button aria-label="إغلاق" onClick={close}><X strokeWidth={3} /></button></div></header>
      <p className="invite-text">وصلتك دعوة من <b>{from.name}</b> <small dir="ltr">@{from.username}</small><br />إذا قبلتها يرى كل منكما تقدم الآخر في الحفظ.</p>
      <div className="two"><button className="btn-add" disabled={busy} onClick={accept}>قبول الدعوة</button><button className="btn-line" onClick={close}>لا، شكراً</button></div>
    </Modal>
  )
}
