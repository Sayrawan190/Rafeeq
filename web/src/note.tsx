import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Bold, Highlighter, RemoveFormatting } from 'lucide-react'

/* Notes are kept as plain text in which **bold** and ==highlighted== parts are marked. */

type Style = 'bold' | 'mark'
interface Run { text: string; bold: boolean; mark: boolean }
const SIGN: Record<Style, string> = { bold: '**', mark: '==' }
const STYLES = Object.keys(SIGN) as Style[]
const MAX = 5000 // the server's limit

const join = (runs: Run[]) => runs.reduce<Run[]>((a, r) => {
  const last = a.at(-1)
  if (last && last.bold === r.bold && last.mark === r.mark) last.text += r.text
  else if (r.text) a.push({ ...r })
  return a
}, [])
function parse(note: string) {
  const parts = note.split(/(\*\*|==)/), now = { bold: false, mark: false }
  const left = { bold: parts.filter((p) => p === SIGN.bold).length, mark: parts.filter((p) => p === SIGN.mark).length }
  return join(parts.map((p) => {
    const style = STYLES.find((s) => SIGN[s] === p)
    // A sign without a partner is just text.
    if (!style || (!now[style] && left[style] < 2)) return { text: p, ...now }
    left[style]--
    now[style] = !now[style]
    return { text: '', ...now }
  }))
}
function write(runs: Run[]) {
  let out = '', now = { bold: false, mark: false }
  for (const r of [...runs, { text: '', bold: false, mark: false }]) {
    for (const s of STYLES) if (r[s] !== now[s]) out += SIGN[s]
    now = r
    out += r.text
  }
  return out
}

export const NoteText = ({ note }: { note: string }) => <>{parse(note.trim()).map((r, i) => {
  const text = r.mark ? <mark>{r.text}</mark> : r.text
  return r.bold ? <strong key={i}>{text}</strong> : <span key={i}>{text}</span>
})}</>

/** What the browser has made of the field while typing. */
function readDom(node: Node, style = { bold: false, mark: false }): Run[] {
  return [...node.childNodes].flatMap((n, i) => {
    if (n.nodeType === Node.TEXT_NODE) return [{ text: n.nodeValue!, ...style }]
    if (n.nodeName === 'BR') return [{ text: '\n', ...style }]
    const inner = readDom(n, { bold: style.bold || n.nodeName === 'STRONG', mark: style.mark || n.nodeName === 'MARK' })
    return n.nodeName === 'DIV' && i ? [{ text: '\n', ...style }, ...inner] : inner
  })
}
function draw(el: HTMLElement, runs: Run[]) {
  el.replaceChildren(...runs.map((r) => {
    let node: Node = document.createTextNode(r.text)
    for (const s of STYLES) if (r[s]) { const wrap = document.createElement(s === 'bold' ? 'strong' : 'mark'); wrap.append(node); node = wrap }
    return node
  }))
}
const textOf = (runs: Run[]) => runs.map((r) => r.text).join('')
/** The selected part of the field, as positions in its text. */
function selected(el: HTMLElement) {
  const sel = getSelection()
  if (!sel?.rangeCount || sel.isCollapsed) return null
  const range = sel.getRangeAt(0)
  if (!el.contains(range.commonAncestorContainer)) return null
  const upTo = (node: Node, offset: number) => { const r = document.createRange(); r.setStart(el, 0); r.setEnd(node, offset); return textOf(readDom(r.cloneContents())).length }
  const from = upTo(range.startContainer, range.startOffset), to = upTo(range.endContainer, range.endOffset)
  return to > from ? { from, to, range } : null
}
function select(el: HTMLElement, from: number, to: number) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange()
  for (let at = 0, n = walker.nextNode(); n; n = walker.nextNode()) {
    const end = at + n.nodeValue!.length
    if (from >= at && from < end) range.setStart(n, from - at)
    if (to > at && to <= end) { range.setEnd(n, to - at); break }
    at = end
  }
  getSelection()!.removeAllRanges()
  getSelection()!.addRange(range)
}
const split = (runs: Run[], from: number, to: number) => {
  let at = 0
  return runs.flatMap((r) => {
    const a = Math.max(0, Math.min(r.text.length, from - at)), b = Math.max(0, Math.min(r.text.length, to - at))
    at += r.text.length
    return [{ ...r, text: r.text.slice(0, a), inside: false }, { ...r, text: r.text.slice(a, b), inside: true }, { ...r, text: r.text.slice(b), inside: false }].filter((x) => x.text)
  })
}

/** The notes field. Selecting text brings its tools up against the selection itself. */
export function NoteField({ label, value, placeholder, onChange, onFull }: { label: string; value: string; placeholder: string; onChange: (note: string) => void; onFull: () => void }) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLDivElement>(null)
  const pressing = useRef(false)
  const [bar, setBar] = useState<{ x: number; y: number; below: boolean; bold: boolean; mark: boolean } | null>(null)

  useLayoutEffect(() => {
    const el = field.current!
    draw(el, parse(value))
    if (!el.isContentEditable) el.contentEditable = 'true' // browsers without plaintext-only
  }, [])

  const place = () => {
    const el = field.current!, s = selected(el)
    if (!s || !el.contains(document.activeElement)) return setBar(null)
    const r = s.range.getBoundingClientRect(), box = root.current!.getBoundingClientRect()
    // Phones put their own menu above the selection, so ours goes under it and clear of the handles.
    const touch = matchMedia('(pointer: coarse)').matches
    const below = touch || r.top - 56 < (el.closest('dialog')?.getBoundingClientRect().top ?? 0)
    const inside = split(readDom(el), s.from, s.to).filter((x) => x.inside)
    setBar({ x: Math.max(74, Math.min(box.width - 74, r.left + r.width / 2 - box.left)), y: below ? r.bottom - box.top + (touch ? 26 : 9) : r.top - box.top - 9, below, bold: inside.every((x) => x.bold), mark: inside.every((x) => x.mark) })
  }
  const placeRef = useRef(place)
  placeRef.current = place
  useEffect(() => {
    const change = () => { if (!pressing.current) placeRef.current() }
    const up = () => { if (pressing.current) { pressing.current = false; setTimeout(() => placeRef.current()) } }
    document.addEventListener('selectionchange', change)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
    return () => { document.removeEventListener('selectionchange', change); removeEventListener('pointerup', up); removeEventListener('pointercancel', up) }
  }, [])

  const restyle = (style: Style | null) => {
    const el = field.current!, s = selected(el)
    if (!s) return
    const runs = split(readDom(el), s.from, s.to)
    const on = style && !runs.every((r) => !r.inside || r[style])
    const next = join(runs.map(({ inside, ...r }) => !inside ? r : style ? { ...r, [style]: !!on } : { ...r, bold: false, mark: false }))
    const note = write(next)
    if (note.length > MAX) return onFull()
    draw(el, next)
    el.focus()
    select(el, s.from, s.to)
    onChange(note)
    place()
  }
  const input = () => {
    const el = field.current!, runs = join(readDom(el))
    if (!textOf(runs).trim()) { if (textOf(runs).length < 2) el.replaceChildren(); return onChange('') }
    onChange(write(runs))
  }
  // React has no beforeinput of its own.
  useEffect(() => {
    const el = field.current!
    const before = (e: InputEvent) => {
      const adding = e.data ?? e.dataTransfer?.getData('text/plain') ?? (e.inputType.startsWith('insert') ? '\n' : '')
      if (adding && !e.isComposing && write(join(readDom(el))).length + adding.length > MAX) { e.preventDefault(); onFull() }
    }
    el.addEventListener('beforeinput', before)
    return () => el.removeEventListener('beforeinput', before)
  }, [])

  const tool = (name: string, on: boolean | undefined, act: () => void, icon: React.ReactNode) =>
    <button type="button" aria-label={name} title={name} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={act}>{icon}</button>
  return (
    <div className="note" ref={root} onBlur={(e) => { if (!root.current!.contains(e.relatedTarget)) setBar(null) }}>
      <span className="mini-label green" id={id} onClick={() => field.current!.focus()}>{label}</span>
      <div ref={field} className="field note-field" role="textbox" aria-multiline="true" aria-labelledby={id} contentEditable="plaintext-only" suppressContentEditableWarning data-placeholder={placeholder}
        onInput={input} onPointerDown={(e) => { if (e.pointerType === 'mouse') { pressing.current = true; setBar(null) } }}
        onPaste={(e) => { if (field.current!.contentEditable === 'true') { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')) } }}
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.code === 'KeyB') { e.preventDefault(); restyle('bold') } }} />
      {bar && (
        <div className="note-bar" role="toolbar" aria-label="تنسيق النص المحدد" data-below={bar.below || undefined} style={{ left: bar.x, top: bar.y }}>
          {tool('عريض', bar.bold, () => restyle('bold'), <Bold />)}
          {tool('تظليل', bar.mark, () => restyle('mark'), <Highlighter />)}
          {tool('إزالة التنسيق', undefined, () => restyle(null), <RemoveFormatting />)}
        </div>
      )}
    </div>
  )
}
