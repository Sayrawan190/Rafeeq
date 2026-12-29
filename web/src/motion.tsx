import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Check } from 'lucide-react'

/* Movement shared by the screens. Lengths of the CSS parts are in styles.css under "motion". */

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** Settles with one small overshoot. */
export const SPRING = CSS.supports('transition-timing-function', 'linear(0, 1)') ? 'linear(0, .36 10%, .8 22%, 1.04 34%, 1.07 43%, 1.03 56%, .99 70%, 1)' : 'cubic-bezier(.2, 1.3, .4, 1)'

/** Steps as dots. Finished ones are joined by a line that draws itself. `next` also draws it to the step in progress. */
export function Trail({ total, done, next, label }: { total: number; done: number; next?: boolean; label: string }) {
  return (
    <div className="trail" role="img" aria-label={label} data-next={next || undefined}>
      {Array.from({ length: total }, (_, i) => <span key={i} data-on={i < done || undefined} data-now={(next && i === done) || undefined}><i /><em><Check strokeWidth={3.5} /></em></span>)}
    </div>
  )
}

/** Small pieces thrown out of a finished task. */
const PIECES = Array.from({ length: 12 }, (_, i) => ({ '--turn': `${i * 30 + (i % 2) * 8}deg`, '--far': `${[24, 32, 27][i % 3]}px`, background: ['#e0b04f', '#7fc46a', '#e27f5d', '#5fae9c'][i % 4] }) as CSSProperties)
export const Burst = () => <span className="burst" aria-hidden="true">{PIECES.map((style, i) => <i key={i} style={style} />)}</span>

/** Shows `bones` until `ready`, then lets them melt off the content lying under them. A difference in height is eased. */
export function Melt({ ready, bones, children }: { ready: boolean; bones: ReactNode; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const height = useRef(0)
  const [solid, setSolid] = useState(!ready)
  if (!ready && !solid) setSolid(true)
  useLayoutEffect(() => {
    const el = box.current!, now = el.offsetHeight, before = height.current
    height.current = now
    if (ready && solid && before && before !== now && !calm()) el.animate([{ height: `${before}px`, overflowY: 'clip' }, { height: `${now}px`, overflowY: 'clip' }], { duration: 300, easing: 'ease-out' })
  }, [ready])
  return (
    <div className="melt" ref={box} aria-busy={!ready}>
      {ready && <div className="stacked">{children}</div>}
      {solid && <div className="stacked bones" inert data-out={ready || undefined} onAnimationEnd={(e) => { if (ready && e.target === e.currentTarget) setSolid(false) }}>{bones}</div>}
      {!ready && <span className="sr-only" role="status">جارٍ التحميل</span>}
    </div>
  )
}

/** A list whose removed rows fold away. When the last one has gone, `empty` rises in its place. */
export function ItemList<T>({ items, id, empty, children }: { items: T[]; id: (item: T) => string; empty?: ReactNode; children: (item: T) => ReactNode }) {
  const live = new Map(items.map((x) => [id(x), x]))
  const known = useRef(new Map<string, T>())
  for (const [k, x] of live) known.current.set(k, x)
  const now = [...live.keys()], sig = now.join(' ')
  const [seen, setSeen] = useState({ sig, rows: now, added: new Set<string>(), used: now.length > 0 })
  let { rows, added, used } = seen
  if (seen.sig !== sig) {
    // Rows that left stay where they were, after the row that was above them.
    rows = [...now]
    seen.rows.forEach((k, i) => { if (!live.has(k)) rows.splice(rows.indexOf(seen.rows[i - 1]) + 1, 0, k) })
    added = new Set(now.filter((k) => !seen.rows.includes(k)))
    used = true
    setSeen({ sig, rows, added, used })
  }
  const drop = (k: string) => { known.current.delete(k); setSeen((s) => ({ ...s, rows: s.rows.filter((x) => x !== k) })) }
  return <>
    {rows.map((k) => {
      const left = !live.has(k)
      return (
        <div className="fold" key={k} data-left={left || undefined} data-new={added.has(k) || undefined} inert={left} onAnimationEnd={(e) => { if (left && e.target === e.currentTarget) drop(k) }}>
          <div>{children(known.current.get(k)!)}</div>
        </div>
      )
    })}
    {!rows.length && empty && <div className={used ? 'fold rise' : 'fold'}><div>{empty}</div></div>}
  </>
}

const HOLD = 1200
/** For what cannot be undone: acts only after being held down, and letting go early cancels it. */
export function HoldButton({ onConfirm, ask, className = '', children }: { onConfirm: () => unknown; ask: string; className?: string; children: ReactNode }) {
  const fill = useRef<HTMLElement>(null)
  const run = useRef<Animation | null>(null)
  const pressed = useRef(false)
  const [hint, setHint] = useState(false)
  useEffect(() => { if (!hint) return; const t = setTimeout(() => setHint(false), 1800); return () => clearTimeout(t) }, [hint])
  useEffect(() => () => { if (run.current) run.current.onfinish = null }, [])
  const start = () => {
    pressed.current = true
    if (run.current) return
    setHint(false)
    const a = fill.current!.animate({ clipPath: ['inset(0 0 0 100%)', 'inset(0)'] }, { duration: HOLD, fill: 'forwards' })
    run.current = a
    a.onfinish = async () => { try { await onConfirm() } finally { run.current = null; a.cancel() } }
  }
  const stop = () => {
    const a = run.current
    if (!a || a.playState === 'finished') return
    run.current = null
    a.onfinish = () => a.cancel()
    a.playbackRate = -6
    setHint(true)
  }
  const label = hint ? 'استمر بالضغط' : children
  return (
    <button type="button" className={`hold ${className}`} onPointerDown={(e) => { if (!e.button) start() }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onBlur={stop}
      onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) start() } }} onKeyUp={stop} onContextMenu={(e) => e.preventDefault()}
      // Screen readers click without pressing, so they are asked instead.
      onClick={() => { if (!pressed.current && confirm(ask)) onConfirm(); pressed.current = false }}>
      <span aria-live="polite">{label}</span>
      {/* The same words in white on red, uncovered from the right. */}
      <i ref={fill} aria-hidden="true">{label}</i>
    </button>
  )
}

const OPEN = 104
/** Dragging the row to the right uncovers one action beside it, which stays open until used or dismissed. */
export function Swipe({ label, icon, onAction, children }: { label: string; icon: ReactNode; onAction: () => void; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const face = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; from: number; on: boolean; lastX: number; lastT: number; speed: number } | null>(null)
  const at = useRef(0)
  const moved = useRef(false)
  const [open, setOpen] = useState(false)
  const place = (x: number) => {
    at.current = x
    root.current!.style.setProperty('--open', String(Math.min(1, Math.max(0, x / OPEN))))
    face.current!.style.translate = x ? `${x}px` : ''
  }
  const settle = (to: boolean) => { delete root.current!.dataset.drag; place(to ? OPEN : 0); setOpen(to) }
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => { if (!root.current!.contains(e.target as Node)) settle(false) }
    addEventListener('pointerdown', outside)
    return () => removeEventListener('pointerdown', outside)
  }, [open])
  const end = () => {
    const d = drag.current
    drag.current = null
    if (d?.on) settle(Math.abs(d.speed) > 0.4 ? d.speed > 0 : at.current > OPEN / 2)
  }
  return (
    <div className="swipe" ref={root}
      onPointerDown={(e) => { moved.current = false; if (!e.button && e.isPrimary) drag.current = { x: e.clientX, y: e.clientY, from: at.current, on: false, lastX: e.clientX, lastT: e.timeStamp, speed: 0 } }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        const dx = e.clientX - d.x, dy = e.clientY - d.y
        if (!d.on) {
          if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) { drag.current = null; return }
          if (Math.abs(dx) < 8) return
          d.on = moved.current = true
          d.x += Math.sign(dx) * 8
          root.current!.dataset.drag = ''
          root.current!.setPointerCapture(e.pointerId)
        }
        if (e.timeStamp > d.lastT) { d.speed = (e.clientX - d.lastX) / (e.timeStamp - d.lastT); d.lastX = e.clientX; d.lastT = e.timeStamp }
        const x = d.from + e.clientX - d.x
        place(x < 0 ? x / 8 : x > OPEN ? OPEN + (x - OPEN) / 4 : x)
      }}
      onPointerUp={end} onPointerCancel={end}>
      <button className="swipe-action" onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) settle(true) }} onBlur={() => settle(false)} onClick={() => { settle(false); onAction() }}>{icon}<span>{label}</span></button>
      <div className="swipe-face" ref={face} onClickCapture={(e) => {
        if (!moved.current && !at.current) return
        e.preventDefault(); e.stopPropagation()
        if (!moved.current) settle(false)
      }}>{children}</div>
    </div>
  )
}

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent)
/** Past the end, `content` gives a little against the finger and springs back. `box` is what scrolls; without it, the page. */
function elastic(content: HTMLElement, box?: HTMLElement) {
  if (calm()) return
  const host = box ?? content, scroller = box ?? document.scrollingElement!
  const atEnd = () => scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1
  // Lists and dialogs inside the page look after themselves.
  const ours = (e: Event) => { const inner = (e.target as Element).closest('dialog, [role=listbox], [data-grab]'); return !inner || !host.contains(inner) }
  let from: { x: number; y: number } | null = null, pull = 0, turned = 0, timer = 0
  const set = (distance: number) => { pull = distance > 0 ? 90 * (1 - Math.exp(-distance / 220)) : 0; content.style.translate = pull ? `0 ${-pull}px` : '' }
  const release = () => {
    from = null; turned = 0
    if (!pull) return
    const y = pull
    content.style.transition = ''
    set(0)
    content.animate({ translate: [`0 ${-y}px`, '0 0'] }, { duration: 560, easing: SPRING })
  }
  const start = (e: TouchEvent) => { from = e.touches.length === 1 && atEnd() && ours(e) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null }
  const move = (e: TouchEvent) => {
    if (!from) return
    const dy = from.y - e.touches[0].clientY
    // Decided by the first movement: a scroll back up, or a sideways one, is left to the browser.
    if (!pull && (dy <= 0 || Math.abs(e.touches[0].clientX - from.x) > dy || !e.cancelable)) { from = null; return }
    e.preventDefault()
    set(Math.max(1, dy))
  }
  const wheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.deltaY <= 0 || !ours(e) || !atEnd()) return
    turned = Math.min(400, turned + e.deltaY * (e.deltaMode ? 16 : 0.5))
    content.style.transition = 'translate .12s ease-out'
    set(turned)
    clearTimeout(timer)
    timer = window.setTimeout(release, 130)
  }
  host.addEventListener('touchstart', start, { passive: true })
  host.addEventListener('touchmove', move, { passive: false })
  host.addEventListener('touchend', release)
  host.addEventListener('touchcancel', release)
  if (!isMac) host.addEventListener('wheel', wheel, { passive: true }) // Macs already do this
  return () => {
    clearTimeout(timer)
    host.removeEventListener('touchstart', start); host.removeEventListener('touchmove', move); host.removeEventListener('touchend', release); host.removeEventListener('touchcancel', release); host.removeEventListener('wheel', wheel)
  }
}
export function ElasticPage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => elastic(ref.current!), [])
  return <main className="screen tabbed" ref={ref}>{children}</main>
}
export function ElasticList({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => elastic(ref.current!.firstElementChild!.firstElementChild as HTMLElement, ref.current!), [])
  // The outer child keeps its height while the inner one moves, so the scroll position holds still.
  return <div className={className} ref={ref}><div><div>{children}</div></div></div>
}
