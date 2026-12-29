import { Component, type ErrorInfo, type ReactNode } from 'react'
import { ApiError } from './api'

/** The window as "393x852 touch", to see what someone's problem looked like. */
export const screenText = () => `${innerWidth}x${innerHeight}${navigator.maxTouchPoints ? ' touch' : ''}`

const sent = new Set<string>()
/** Tells the server about an error, once per visit. Refused requests are not errors of ours, and the server keeps its own. */
export function report(error: unknown, more = '') {
  if (error instanceof ApiError || (error as Error)?.name === 'AbortError') return
  const e = error instanceof Error ? error : new Error(String(error))
  const message = `${e.name === 'Error' ? '' : `${e.name}: `}${e.message}`.slice(0, 500) || 'خطأ بلا وصف'
  if (sent.has(message) || sent.size >= 10 || /ResizeObserver loop|^Script error/.test(message) || /(chrome|moz|safari-web)-extension:/.test(e.stack ?? '')) return
  sent.add(message)
  fetch('/api/errors', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message, stack: `${e.stack ?? ''}${more}`.slice(0, 8000), path: location.pathname.slice(0, 300), screen: screenText() }) }).catch(() => { /* offline */ })
}
addEventListener('error', (e) => report(e.error ?? e.message))
addEventListener('unhandledrejection', (e) => report(e.reason))

/** Instead of a blank page when a screen breaks. */
export class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError = () => ({ broken: true })
  componentDidCatch(e: Error, info: ErrorInfo) { report(e, `\n${info.componentStack ?? ''}`) }
  render() {
    return this.state.broken
      ? <div className="center"><p>حدث خطأ غير متوقع، ووصلنا بلاغ عنه.</p><button className="btn-main narrow" onClick={() => location.reload()}>أعد فتح الصفحة</button></div>
      : this.props.children
  }
}
