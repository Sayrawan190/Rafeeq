import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { latinDigits } from './lib'

const EMBLEM = [
  'M434 692V582c0-58 36-78 70-97 26-15 40-28 45-53 5 25 19 38 45 53 34 19 70 39 70 97v110l-14-16v-94c0-46-28-64-60-82-20-11-33-21-41-35-8 14-21 24-41 35-32 18-60 36-60 82v94z',
  'M549 490q4 17 15 21-11 4-15 21-4-17-15-21 11-4 15-21zM588 617q5 14 18 19-13 5-18 19-5-14-18-19 13-5 18-19z',
  'M577 525c42 26 64 62 64 98 0 44-36 58-62 72-20 11-30 26-29 51-16-20-14-46 10-62 30-19 65-26 66-60 1-24-17-46-38-43-11 2-19 11-27 24 10-28 18-52 16-80z',
  'M456 689c36-2 74 18 92 55-28-24-64-35-106-34zM640 689c-36-2-72 18-90 55 28-24 62-35 104-34zM439 702l-38 42c54-16 112-4 148 26 36-30 94-42 146-26l-36-42 13 22c-44-8-92 4-123 32-31-28-80-40-124-32z',
]
/** Redrawn from the design screenshot. To use the original, export it as SVG and replace this component's content. */
export function Logo() {
  const id = useId()
  return (
    <svg className="logo" viewBox="360 428 378 462" role="img" aria-label="رفيق الحفظ">
      <defs><linearGradient id={id} gradientUnits="userSpaceOnUse" x1="430" y1="440" x2="660" y2="880">
        <stop stopColor="#d9ae68" /><stop offset=".3" stopColor="#a97b3b" /><stop offset=".55" stopColor="#dcb06a" /><stop offset=".75" stopColor="#b07f3c" /><stop offset="1" stopColor="#a87637" />
      </linearGradient></defs>
      <g fill={`url(#${id})`}>
        {EMBLEM.map((p) => <path key={p} d={p} />)}
        <text x="549" y="862" textAnchor="middle" textLength="362" lengthAdjust="spacingAndGlyphs" style={{ font: '700 96px Amiri' }}>رَفيق الحِفظ</text>
      </g>
    </svg>
  )
}

export const Corner = ({ at }: { at: 'tr' | 'tl' | 'br' | 'bl' }) => (
  <svg className={`corner ${at}`} viewBox="0 0 146 134" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" aria-hidden="true">
    <path d="M144 3H42C18 3 3 18 3 42v90" />
    <path d="M94 5c-4 14-17 11-24 21-4 7-1 12-6 18M5 90c14-4 11-17 21-24 7-4 12-1 18-6M20 22c12-12 30-12 38-6M20 22c-12 12-10 30-5 38" strokeWidth="2.8" />
    <g fill="currentColor" stroke="none">
      <path d="M3 3c10 0 18 5 21 17C12 18 4 12 3 3zM40 49c-1-10 3-17 10-22 4 9 1 17-10 22zM36 53c-9-2-15-8-17-16 10-1 17 5 17 16zM43 52c7-7 15-9 23-6-5 9-13 11-23 6zM37 55c-6 1-10 0-15-4 5-4 11-2 15 4z" />
      <path d="M58 55q2 7 8 9-6 2-8 9-2-7-8-9 6-2 8-9z" />
    </g>
  </svg>
)

/** Bottom sheet or side drawer, on the browser's own modal dialog. */
export function Modal({ kind, label, onClose, children }: { kind: 'sheet' | 'drawer'; label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    const page = document.documentElement.style, before = page.overflow // a dialog may open over another
    d.showModal()
    page.overflow = 'hidden'
    return () => { d.close(); page.overflow = before }
  }, [])
  return (
    <dialog ref={ref} className={kind} aria-label={label} onCancel={(e) => { e.preventDefault(); if (e.target === e.currentTarget) onClose() /* not for one opened over this */ }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-body">{children}</div>
    </dialog>
  )
}

export function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const set = (n: number) => onChange(Math.min(max, Math.max(min, n)))
  return (
    <div className="stepper">
      <span className="mini-label">{label}</span>
      <div className="field">
        <input inputMode="numeric" aria-label={label} key={value} defaultValue={value}
          onBlur={(e) => { const n = parseInt(e.target.value.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)), 10); if (Number.isNaN(n)) e.target.value = String(value); else { set(n); e.target.value = String(Math.min(max, Math.max(min, n))) } }}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
        <span className="steps">
          <button type="button" aria-label={`زيادة ${label}`} disabled={value >= max} onClick={() => set(value + 1)}><ChevronUp /></button>
          <button type="button" aria-label={`إنقاص ${label}`} disabled={value <= min} onClick={() => set(value - 1)}><ChevronDown /></button>
        </span>
      </div>
    </div>
  )
}
/** A select whose list we draw ourselves: browsers do not let a page recolour the native one. */
export function Select({ label, value, options, onChange, className = '' }: { label: string; value: number; options: { value: number; label: string }[]; onChange: (n: number) => void; className?: string }) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState({ up: false, room: 304 })
  const [active, setActive] = useState(0)
  const selected = Math.max(0, options.findIndex((o) => o.value === value))

  const show = () => {
    const r = root.current!.getBoundingClientRect()
    const sheet = root.current!.closest('dialog')?.getBoundingClientRect()
    const below = (sheet ? Math.min(sheet.bottom, innerHeight) : innerHeight - 92) - r.bottom - 8 // the tab bar covers the bottom of a page
    const above = r.top - (sheet ? sheet.top : 76) - 8
    const up = below < 304 && above > below
    setPlace({ up, room: Math.min(304, Math.max(140, up ? above : below)) })
    setActive(selected)
    setOpen(true)
  }
  const pick = (i: number) => { setOpen(false); if (options[i].value !== value) onChange(options[i].value) }
  // Scrolls the list only, never the page.
  useLayoutEffect(() => {
    const ul = list.current, li = ul?.children[active] as HTMLElement | undefined
    if (!open || !ul || !li) return
    if (li.offsetTop < ul.scrollTop) ul.scrollTop = li.offsetTop
    else if (li.offsetTop + li.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTop = li.offsetTop + li.offsetHeight - ul.clientHeight
  }, [open, active])
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => { if (!root.current!.contains(e.target as Node)) setOpen(false) }
    addEventListener('pointerdown', outside)
    return () => removeEventListener('pointerdown', outside)
  }, [open])

  const key = (e: KeyboardEvent) => {
    const last = options.length - 1
    const to: Record<string, number> = { ArrowDown: Math.min(last, active + 1), ArrowUp: Math.max(0, active - 1), Home: 0, End: last, PageDown: Math.min(last, active + 6), PageUp: Math.max(0, active - 6) }
    if (e.key === 'Tab') return setOpen(false)
    if (e.key === 'Escape') { if (open) { e.preventDefault(); setOpen(false) } return }
    const typing = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.key === ' ' && Date.now() - typed.current.at > 900)
    if (e.key === 'Enter' || e.key === ' ' && !typing) { e.preventDefault(); return open ? pick(active) : show() }
    if (e.key in to) { e.preventDefault(); return open ? setActive(to[e.key]) : show() }
    if (!typing) return
    // Typing jumps to an option by its name or number.
    e.preventDefault()
    const now = Date.now()
    typed.current = { text: (now - typed.current.at > 900 ? '' : typed.current.text) + e.key, at: now }
    const fold = (s: string) => latinDigits(s).replace(/[أإآ]/g, 'ا')
    const q = fold(typed.current.text)
    const hit = options.findIndex((o) => { const t = fold(o.label); return t.startsWith(q) || t.replace(/^\d+\. /, '').startsWith(q) })
    if (!open) show()
    if (hit >= 0) setActive(hit)
  }
  return (
    <div className={`select ${className}`} ref={root}>
      <button type="button" className="field" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}l`}
        aria-activedescendant={open ? `${id}-${active}` : undefined} onClick={() => open ? setOpen(false) : show()} onKeyDown={key}>
        <span>{options[selected].label}</span><Updown />
      </button>
      {open && (
        <ul ref={list} id={`${id}l`} role="listbox" aria-label={label} className={place.up ? 'up' : ''} style={{ maxHeight: place.room }}>
          {options.map((o, i) => (
            <li key={o.value} id={`${id}-${i}`} role="option" aria-selected={i === selected} data-active={i === active || undefined}
              onPointerMove={() => { if (i !== active) setActive(i) }} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i)}>{o.label}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
export const Updown = () => <span className="updown" aria-hidden="true"><ChevronUp /><ChevronDown /></span>

/** Shown as a popover so it stays above open dialogs. */
export function Toast({ message }: { message: { text: string; id: number } | null }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current!
    if (!message) return
    el.showPopover?.()
    return () => el.hidePopover?.()
  }, [message])
  return <div ref={ref} popover="manual" className="toast" role="status">{message?.text}</div>
}
