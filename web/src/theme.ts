import { flushSync } from 'react-dom'

export type Theme = 'light' | 'dark'

export function applyTheme(theme: Theme, signedIn = true) {
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name=theme-color]')!.setAttribute('content', !signedIn ? '#183b30' : theme === 'dark' ? '#161512' : '#f8f4e5')
}

/** Runs `change`, letting the new colours spread out from the point that was pressed. Changes at once where that is not possible. */
export function spread({ x, y }: { x: number; y: number }, change: () => void) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return change()
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  document.startViewTransition(() => flushSync(change)).ready.then(() => {
    document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 550, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' })
  }, () => { /* the page was hidden: the colours changed without the effect */ })
}
