import { calm, SPRING } from './motion'

interface Target { can: (day: number) => boolean; over: (day: number | null) => void; drop: (day: number) => void }
const TILT = [0, -3, 2.5]

/** Drags the picked rows as one pile. They gather under the pointer, and either drop into a [data-day] or fly back. */
export function dragStack(down: PointerEvent, grabbed: HTMLElement, picked: HTMLElement[], { can, over, drop }: Target) {
  const rows = [grabbed, ...picked.filter((r) => r !== grabbed)] // the first lies on top
  const time = (ms: number) => calm() ? 0 : ms
  let layer: HTMLElement | null = null, x = down.clientX, y = down.clientY, day: number | null = null, frame = 0
  const shift = () => [x - down.clientX, y - down.clientY]

  const lift = () => {
    layer = document.createElement('div')
    layer.className = 'pile'
    const top = grabbed.getBoundingClientRect()
    const cards = rows.map((row, i) => {
      const r = row.getBoundingClientRect(), card = row.cloneNode(true) as HTMLElement
      Object.assign(card.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, transformOrigin: `${down.clientX - top.left}px ${down.clientY - top.top}px` })
      card.animate([{}, { translate: `${top.left - r.left + i * 5}px ${top.top - r.top + i * 7}px`, rotate: `${TILT[i] ?? 0}deg`, scale: 0.82, opacity: i > 2 ? 0 : 1 }], { duration: time(300), easing: SPRING, fill: 'forwards' })
      row.dataset.lifted = ''
      return card
    })
    layer.append(...cards.toReversed())
    if (rows.length > 1) {
      const n = document.createElement('b')
      n.textContent = String(rows.length)
      Object.assign(n.style, { left: `${down.clientX}px`, top: `${down.clientY}px` })
      layer.append(n)
    }
    document.body.append(layer)
    document.documentElement.dataset.dragging = ''
    follow()
  }
  // Runs every frame, so the page scrolls while the pile is held near its edge.
  const follow = () => {
    const [dx, dy] = shift()
    layer!.style.translate = `${dx}px ${dy}px`
    const edge = y < 110 ? y - 110 : y > innerHeight - 170 ? y - innerHeight + 170 : 0
    if (edge) scrollBy(0, Math.max(-14, Math.min(14, edge / 6)))
    const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-day]')
    const next = hit && can(Number(hit.dataset.day)) ? Number(hit.dataset.day) : null
    if (next !== day) { day = next; over(day) }
    frame = requestAnimationFrame(follow)
  }
  const move = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return
    x = e.clientX; y = e.clientY
    if (!layer && Math.hypot(...shift()) > 6) lift()
  }
  const end = (e: Event) => {
    if (e instanceof PointerEvent && e.pointerId !== down.pointerId) return
    if (e instanceof KeyboardEvent && e.key !== 'Escape') return
    for (const [type, f] of EVENTS) removeEventListener(type, f as EventListener)
    if (!layer) return
    cancelAnimationFrame(frame)
    delete document.documentElement.dataset.dragging
    over(null)
    const pile = layer, [dx, dy] = shift(), into = e.type === 'pointerup' && day !== null ? document.querySelector(`[data-day="${day}"]`)!.getBoundingClientRect() : null
    // The press that ends a drag is not a tap on the row under it.
    const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault() }
    addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => removeEventListener('click', swallow, { capture: true }))
    pile.querySelector(':scope > b')?.remove()
    const cards = [...pile.children] as HTMLElement[]
    const landed = cards.toReversed().map((card, i) => {
      const left = parseFloat(card.style.left) + dx, top = parseFloat(card.style.top) + dy
      const home = rows[i].getBoundingClientRect()
      const to = into ? { translate: `${into.left + 12 - left}px ${into.bottom - card.offsetHeight - 8 - top}px`, rotate: '0deg', scale: 0.96, opacity: 0 } : { translate: `${home.left - left}px ${home.top - top}px`, rotate: '0deg', scale: 1, opacity: 1 }
      return card.animate(to, { duration: time(into ? 240 : 320), easing: into ? 'ease-in' : SPRING, fill: 'forwards' }).finished
    })
    Promise.all(landed).finally(() => { pile.remove(); for (const r of rows) delete r.dataset.lifted })
    if (into) drop(day!)
  }
  const EVENTS = [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', end]] as const
  for (const [type, f] of EVENTS) addEventListener(type, f as EventListener)
}
