import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { ArrowRight, Bookmark, ChevronLeft, ChevronRight } from 'lucide-react'
import { SURAHS } from '../lib'
import { report } from '../report'
import { back, go } from '../router'
import { useStore } from '../store'
import { Corner } from '../ui'

type Line = ['h', number] | ['b'] | ['t', string[], string]
interface PageFile { page: number; juz: number; hizb: number; surahs: number[]; lines: Line[] }
/** em: width of the page's printed line, measured at font size 1. short: lines the print centres instead of filling. */
interface Page extends PageFile { em: number; short: boolean[] }

const fonts = new Map<number, Promise<unknown>>()
/** Each mushaf page has its own font from the King Fahd Complex, in which every word is one drawn glyph. */
function loadFont(p: number) {
  if (!fonts.has(p)) {
    const r = new FontFace(`mushaf-${p}`, `url(/quran/fonts/${p}.woff2)`).load().then((f) => document.fonts.add(f))
    r.catch(() => fonts.delete(p))
    fonts.set(p, r)
  }
  return fonts.get(p)!
}
const glyph = (w: string) => w.replace('*', '')
const cache = new Map<number, Promise<Page>>()
async function read(p: number): Promise<Page> {
  const [file] = await Promise.all([
    fetch(`/quran/${p}.json`).then((x) => { if (!x.ok) throw new Error(); return x.json() as Promise<PageFile> }),
    loadFont(p), loadFont(1), // page 1 draws the basmala
  ])
  const c = document.createElement('canvas').getContext('2d')!
  c.font = `100px mushaf-${p}`
  const widths = file.lines.map((l) => l[0] === 't' ? l[1].reduce((a, w) => a + c.measureText(glyph(w)).width / 100, 0) : 0)
  // The first two pages are short centred lines inside a frame, set larger.
  const em = p < 3 ? 11 : Math.max(...widths)
  return { ...file, em, short: widths.map((w) => p < 3 || w < em * 0.93) }
}
function load(p: number) {
  if (p < 1 || p > 604) return null
  if (!cache.has(p)) {
    const r = read(p)
    r.catch((e) => { cache.delete(p); if (navigator.onLine) report(new Error(`تعذّر تحميل صفحة من المصحف: ${(e as Error).name}`)) })
    cache.set(p, r)
  }
  return cache.get(p)!
}
/** What a page prints. While another one loads, the one before it stays. */
function usePage(p: number | null) {
  const [data, setData] = useState<Page | null>(null)
  const [error, setError] = useState(false)
  const get = () => {
    if (p === null) return
    let live = true
    setError(false)
    load(p)!.then((d) => { if (live) setData(d) }, () => { if (live) setError(true) })
    return () => { live = false }
  }
  useEffect(get, [p])
  return { data, error, get }
}

// Wide enough for the mushaf to lie open, the odd page on the right as in print.
const OPEN = matchMedia('(min-width: 1000px) and (min-aspect-ratio: 5/4)')
const useOpen = () => useSyncExternalStore((f) => { OPEN.addEventListener('change', f); return () => OPEN.removeEventListener('change', f) }, () => OPEN.matches)

const BASMALA = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ'
const BASMALA_GLYPHS = ['\ufb51', '\ufb52', '\ufb53', '\ufb54']

function Leaf({ page, data, error, get }: { page: number } & ReturnType<typeof usePage>) {
  const { openSurah } = useStore()
  const [bones, setBones] = useState(true)
  return (
    <div className="mushaf">
      <Corner at="tr" /><Corner at="tl" /><Corner at="br" /><Corner at="bl" />
      {bones && !error && (
        <div className="ayat page-bones" data-opening={page < 3 || undefined} data-out={!!data || undefined} aria-hidden="true" onAnimationEnd={() => { if (data) setBones(false) }}>
          {Array.from({ length: page < 3 ? 8 : 15 }, (_, i) => <i key={i} />)}
        </div>
      )}
      {error ? <div className="center small"><p>تعذّر تحميل الصفحة</p><button className="btn-main narrow" onClick={get}>حاول مرة أخرى</button></div> : data && (
        <div className="ayat" data-opening={data.page < 3 || undefined} style={{ '--em': data.em, fontFamily: `mushaf-${data.page}` } as CSSProperties}>
          {data.lines.map((l, i) => l[0] === 'h'
            ? <button key={i} className="surah-head" onClick={() => openSurah(l[1])}><span>سورة {SURAHS[l[1] - 1].name}</span></button>
            : <p key={i} className="line" data-short={l[0] === 'b' || data.short[i] || undefined}>
              <span className="sr-only">{l[0] === 'b' ? BASMALA : l[2]}</span>
              {(l[0] === 'b' ? BASMALA_GLYPHS : l[1]).map((w, n) => <span key={n} aria-hidden="true" className={w[0] === '*' ? 'ayah-no' : undefined} style={l[0] === 'b' ? { fontFamily: 'mushaf-1' } : undefined}>{glyph(w)}</span>)}
            </p>)}
        </div>
      )}
    </div>
  )
}

export function Reader({ page }: { page: number }) {
  const { state, act, openSurah } = useStore()
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const open = useOpen()
  const first = open ? page - 1 + page % 2 : page, last = open ? first + 1 : page
  const right = usePage(first), left = usePage(open ? last : null), data = right.data
  const marks = state.bookmarks.filter((p) => p >= first && p <= last), saved = marks.length > 0
  const mark = async () => {
    if (!saved) return act('PUT', `/bookmarks/${page}`, { on: true }, `حُفظت علامة على صفحة ${page}`)
    for (const p of marks) await act('PUT', `/bookmarks/${p}`, { on: false }, 'أُزيلت العلامة')
  }
  // The pages on either side, once this one is here.
  useEffect(() => { if (data?.page === first) for (let p = 1; p <= last - first + 1; p++) { load(last + p); load(first - p) } }, [data, first, last])
  const actRef = useRef(act)
  actRef.current = act
  useEffect(() => {
    const t = setTimeout(() => actRef.current('PATCH', '/me', { lastPage: page }), 1500)
    return () => clearTimeout(t)
  }, [page])

  const turn = (n: number) => { const to = n > 0 ? last + 1 : first - (last - first + 1); if (to >= 1 && to <= 604) go(`/read/${to}`, true) }
  const turnRef = useRef(turn)
  turnRef.current = turn
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (e.key === 'ArrowLeft') turnRef.current(1)
      if (e.key === 'ArrowRight') turnRef.current(-1)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])

  const main = SURAHS[((page === first ? data : left.data ?? data)?.surahs[0] ?? 1) - 1]
  return (
    <main className="screen reader" data-open={open || undefined}
      onTouchStart={(e) => { swipe.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null }}
      onTouchEnd={(e) => {
        const s = swipe.current
        if (!s || document.querySelector('dialog[open]')) return
        const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y
        if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) turn(dx > 0 ? 1 : -1)
      }}>
      <header>
        <button className="square-btn" aria-label="رجوع" onClick={() => back('/surahs')}><ArrowRight /></button>
        {data && <button className="reader-title" onClick={() => openSurah(main.n)}>سورة {main.name}</button>}
        <button className="square-btn" aria-label={saved ? 'إزالة العلامة' : 'حفظ علامة على الصفحة'} aria-pressed={saved}
          onClick={mark}><Bookmark /></button>
      </header>
      <div className="leaves">
        <Leaf page={first} {...right} />
        {open && <Leaf page={last} {...left} />}
      </div>
      <footer>
        <button aria-label="الصفحة السابقة" disabled={first === 1} onClick={() => turn(-1)}><ChevronRight /></button>
        <span>{data && <>الجزء {data.juz} · الحزب {data.hizb} · </>}{open ? `صفحة ${first} و${last}` : `صفحة ${page}`}</span>
        <button aria-label="الصفحة التالية" disabled={last === 604} onClick={() => turn(1)}><ChevronLeft /></button>
      </footer>
    </main>
  )
}
