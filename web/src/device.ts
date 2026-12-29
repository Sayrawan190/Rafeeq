import { useSyncExternalStore } from 'react'
import { api } from './api'
import { go } from './router'

/* What this device can do: adding the app to the home screen, and notifications. */

interface InstallPrompt extends Event { prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }> }
export type PushState = 'off' | 'on' | 'blocked' | 'install-first' | 'unsupported'

const INSTALLED = 'rafeeq_installed'
const ua = navigator.userAgent
/** iPads say they are Macs, but no Mac has a touch screen. */
export const isApple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
const isAndroid = /Android/.test(ua)
/** Running from its icon rather than in a browser tab. */
export const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

let prompt: InstallPrompt | null = null
let push: PushState = canPush ? (Notification.permission === 'denied' ? 'blocked' : 'off') : isApple && !standalone ? 'install-first' : 'unsupported'
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
const watch = <T,>(get: () => T) => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, get)
const setPush = (s: PushState) => { push = s; emit() }

// Android and desktop browsers offer their own install dialog, and take the offer back once installed.
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e as InstallPrompt; localStorage.removeItem(INSTALLED); emit() })
addEventListener('appinstalled', () => { prompt = null; markInstalled() })
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.go) go(e.data.go) })

export function markInstalled() { localStorage.setItem(INSTALLED, '1'); emit() }
export const useInstallable = () => watch(() => !standalone && !localStorage.getItem(INSTALLED) && (!!prompt || isApple || isAndroid))
/** Opens the browser's own dialog. False when there is none and the steps have to be shown instead. */
export async function installDirectly() {
  if (!prompt) return false
  const p = prompt
  prompt = null // each offer works once
  try { await p.prompt(); return true } catch { return false } finally { emit() }
}

export const usePush = () => watch(() => push)
const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
async function register(sub: PushSubscription) {
  const { endpoint, keys } = sub.toJSON()
  await api('POST', '/push', { endpoint, p256dh: keys!.p256dh, auth: keys!.auth, tz: Intl.DateTimeFormat().resolvedOptions().timeZone })
}
const worker = async () => { await navigator.serviceWorker.register('/sw.js'); return navigator.serviceWorker.ready }

/** Must be called straight from a tap, or the browser refuses to ask. */
export async function enablePush() {
  const answer = await Notification.requestPermission()
  if (answer !== 'granted') return setPush(answer === 'denied' ? 'blocked' : 'off')
  const [reg, { key }] = await Promise.all([worker(), api<{ key: string }>('GET', '/push')])
  await register(await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }))
  setPush('on')
}
const current = async () => canPush ? (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null : null
export async function disablePush() {
  const sub = await current()
  if (sub) { await api('DELETE', '/push', { endpoint: sub.endpoint }); await sub.unsubscribe() }
  if (canPush) setPush(Notification.permission === 'denied' ? 'blocked' : 'off')
}
/** On every start: keeps the server's copy, its owner and the time zone up to date. */
export async function syncPush() {
  const sub = await current()
  if (!sub || Notification.permission !== 'granted') return
  await register(sub)
  setPush('on')
}
