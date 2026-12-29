// Builds the mushaf files the app serves, from two independent sources:
//   text + metadata : Tanzil (tanzil.net), Uthmani, unmodified
//   line layout     : Quran.com API (Madinah mushaf, 15 lines per page), with the
//                     King Fahd Complex page fonts (one font per page, one glyph per word)
// Every word is cross-checked between both sources; any mismatch aborts the build.
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const cache = path.join(root, '.cache/quran')
const out = path.join(root, 'web/public/quran')
fs.mkdirSync(path.join(cache, 'v1'), { recursive: true })
fs.mkdirSync(path.join(out, 'fonts'), { recursive: true })

async function cached(name, url) {
  const f = path.join(cache, name)
  if (!fs.existsSync(f)) {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) })
    if (!r.ok) throw new Error(`${url}: ${r.status}`)
    fs.writeFileSync(f, await r.text())
  }
  return fs.readFileSync(f, 'utf8')
}
async function page(p) {
  const url = `https://api.quran.com/api/v4/verses/by_page/${p}?words=true&word_fields=text_qpc_hafs,code_v1,line_number&per_page=50`
  const f = path.join(cache, `v1/${p}.json`)
  if (!fs.existsSync(f)) {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) })
    if (!r.ok) throw new Error(`${url}: ${r.status}`)
    const j = await r.json()
    fs.writeFileSync(f, JSON.stringify(j.verses.map((v) => ({
      k: v.verse_key, j: v.juz_number, h: v.hizb_number,
      w: v.words.map((x) => [x.text_qpc_hafs, x.line_number, x.char_type_name === 'end' ? 1 : 0, x.code_v1]),
    }))))
  }
  const font = path.join(out, `fonts/${p}.woff2`)
  if (!fs.existsSync(font)) {
    const r = await fetch(`https://verses.quran.foundation/fonts/quran/hafs/v1/woff2/p${p}.woff2`, { signal: AbortSignal.timeout(20000) })
    if (!r.ok) throw new Error(`font ${p}: ${r.status}`)
    fs.writeFileSync(font, Buffer.from(await r.arrayBuffer()))
  }
  return JSON.parse(fs.readFileSync(f, 'utf8'))
}

const [text, xml] = await Promise.all([
  cached('tanzil.txt', 'https://tanzil.net/pub/download/index.php?quranType=uthmani&outType=txt-2&agree=true&marks=true&sajdah=true&alef=true'),
  cached('meta.xml', 'https://tanzil.net/res/text/metadata/quran-data.xml'),
])
const pages = new Array(605)
let next = 1
await Promise.all(Array.from({ length: 6 }, async () => { while (next <= 604) { const p = next++; pages[p] = await page(p) } }))

// Letters only, so two spelling conventions for the same word compare equal.
const letters = (s) => s.normalize('NFD')
  .replace(/[^\u0621-\u063A\u0641-\u064A\u0671\u06CC]/g, '')
  .replace(/[ٱأإآ]/g, 'ا').replace(/[ىی]/g, 'ي').replace(/ء/g, '')
const die = (m) => { throw new Error('Quran check failed: ' + m) }

const attr = (tag, a) => tag.match(new RegExp(`\\b${a}="([^"]*)"`))[1]
const tags = (n) => [...xml.matchAll(new RegExp(`<${n} [^>]*>`, 'g'))].map((m) => m[0])
const suras = tags('sura').map((t) => ({ n: +attr(t, 'index'), name: attr(t, 'name'), ayat: +attr(t, 'ayas'), makki: attr(t, 'type') === 'Meccan' }))
const pageStart = tags('page').map((t) => `${attr(t, 'sura')}:${attr(t, 'aya')}`)
const juzStart = tags('juz').map((t) => `${attr(t, 'sura')}:${attr(t, 'aya')}`)

// Tanzil words per ayah; stand-alone marks (waqf, sajdah, rub) stay with the neighbouring word.
const ayah = {}
const basmala = letters('بسم الله الرحمن الرحيم')
for (const l of text.split('\n')) {
  const m = l.match(/^(\d+)\|(\d+)\|(.*)$/)
  if (!m) continue
  let toks = m[3].trim().split(/\s+/)
  if (m[2] === '1' && m[1] !== '1' && m[1] !== '9') {
    if (letters(toks.slice(0, 4).join('')) !== basmala) die(`no basmala before ${m[1]}:1`)
    toks = toks.slice(4)
  }
  const words = []
  let lead = ''
  for (const t of toks) {
    if (letters(t)) { words.push(lead + t); lead = '' }
    else if (words.length) words[words.length - 1] += ' ' + t
    else lead = t + ' '
  }
  ayah[`${m[1]}:${m[2]}`] = words
}
if (Object.keys(ayah).length !== 6236) die('ayah count')

// Three line ends are wrong in the layout source: the printed lines are all equally wide, and only
// with these moves do these lines measure the same as the rest of their page. [ayah, word, text, new line]
const LINE_FIXES = [['8:6', 10, 'وَهُمۡ', 12], ['36:52', 11, 'وَصَدَقَ', 13]]
for (const [k, i, word, line] of LINE_FIXES) {
  const w = pages.slice(1).flat().find((v) => v.k === k).w[i - 1]
  if (w[0] !== word || w[1] !== line - 1) die(`line fix ${k} no longer applies`)
  w[1] = line
}
// 38:24: the sajdah sign after the last word opens the next line.
const SAJDAH_NEXT_LINE = '38:24'

const info = suras.map((s) => ({ ...s, start: 0, end: 0, juz: 0, pages: 0, byJuz: {} }))
const ayatSize = suras.map(() => []) // pages each ayah fills, in 1/10000 of a page
const seen = new Set()
let merged = 0
const built = []
for (let p = 1; p <= 604; p++) {
  const verses = pages[p]
  if (verses[0].k !== pageStart[p - 1]) die(`page ${p} starts at ${verses[0].k}`)
  const total = verses.reduce((n, v) => n + v.w.filter((w) => !w[2]).length, 0)
  const lines = new Map()
  const starts = []
  const put = (l, glyph) => { if (!glyphs.has(l)) glyphs.set(l, []); glyphs.get(l).push(glyph) }
  const glyphs = new Map()
  for (const v of verses) {
    if (seen.has(v.k)) die('duplicate ' + v.k)
    seen.add(v.k)
    const [sn, an] = v.k.split(':').map(Number)
    const layout = v.w.filter((w) => !w[2])
    const mine = [...ayah[v.k]]
    // The layout source may write two Tanzil words as one unit (or the reverse); align on letters.
    const placed = []
    let i = 0
    for (let q = 0; q < layout.length; q++) {
      let a = letters(layout[q][0]), b = letters(mine[i] ?? ''), w = mine[i++]
      while (a !== b) {
        if (a.startsWith(b) && i < mine.length) { b += letters(mine[i]); w += ' ' + mine[i++]; merged++ }
        else if (b.startsWith(a) && q + 1 < layout.length) { if (layout[q + 1][1] !== layout[q][1]) die(`split across lines ${v.k}`); a += letters(layout[++q][0]); merged++ }
        else die(`${v.k}: "${layout[q][0]}" vs "${w}"`)
      }
      placed.push([w, layout[q][1]])
    }
    if (i !== mine.length) die(`${v.k}: words left over`)
    const end = v.w.find((w) => w[2])
    placed.push([`(${an})`, end[1]])
    if (an === 1) starts.push([placed[0][1], sn])
    for (const [i, w] of v.w.entries()) {
      if (!w[3]) die(`no glyph ${v.k}`)
      if (v.k === SAJDAH_NEXT_LINE && i === v.w.length - 2) {
        const c = [...w[3].replaceAll(' ', '')]
        if (!w[0].includes('۩') || c.length < 2) die('sajdah fix no longer applies')
        put(w[1], c.slice(0, -1).join('')); put(w[1] + 1, c.at(-1))
      } else put(w[1], (w[2] ? '*' : '') + w[3]) // * marks an ayah number
    }
    for (const [w, l] of placed) lines.set(l, [...(lines.get(l) ?? []), w])

    const s = info[sn - 1]
    if (!s.start) { s.start = p; s.juz = v.j }
    s.end = p
    s.pages += layout.length / total
    ayatSize[sn - 1][an - 1] = Math.round((layout.length / total) * 1e4)
    s.byJuz[v.j] = (s.byJuz[v.j] ?? 0) + layout.length / total
  }
  const rows = new Array(p < 3 ? 8 : 15).fill(null)
  for (const l of lines.keys()) rows[l - 1] = ['t', glyphs.get(l), lines.get(l).join(' ')]
  const fill = (rs, i, row) => { if (rs[i] !== null) die(`page ${p}: line ${i + 1} is taken`); rs[i] = row }
  for (const [l, s] of starts) {
    let i = l - 2
    if (s !== 1 && s !== 9) fill(rows, i--, ['b'])
    // As in print, a title can be the last line of the page before.
    if (i >= 0) fill(rows, i, ['h', s])
    else fill(built[p - 1].lines, 14, ['h', s])
  }
  built[p] = { page: p, juz: verses[0].j, hizb: verses[0].h, surahs: [...new Set(verses.map((v) => +v.k.split(':')[0]))], lines: rows }
}
for (let p = 1; p <= 604; p++) {
  if (built[p].lines.length !== (p < 3 ? 8 : 15) || built[p].lines.includes(null)) die(`page ${p} is not full`)
  fs.writeFileSync(path.join(out, `${p}.json`), JSON.stringify(built[p]))
}
if (seen.size !== 6236) die('verses seen ' + seen.size)
for (const s of suras) for (let a = 1; a <= s.ayat; a++) if (!seen.has(`${s.n}:${a}`)) die(`missing ${s.n}:${a}`)
const juzOf = Object.fromEntries(pages.slice(1).flat().map((v) => [v.k, v.j]))
juzStart.forEach((k, i) => { if (juzOf[k] !== i + 1) die('juz ' + (i + 1)) })

const r = (x) => Math.round(x * 1e4) / 1e4
for (const s of info) { s.pages = r(s.pages); for (const j in s.byJuz) s.byJuz[j] = r(s.byJuz[j]) }
fs.writeFileSync(path.join(root, 'shared/surahs.json'), JSON.stringify(info))
fs.writeFileSync(path.join(root, 'shared/ayat.json'), JSON.stringify({ size: ayatSize, juz: juzStart.map((k) => k.split(':').map(Number)) }))
const daily = ['54:17', '29:49', '15:9', '17:9', '38:29', '73:4', '35:29', '17:82', '59:21', '10:57']
fs.writeFileSync(path.join(root, 'shared/daily-ayat.json'), JSON.stringify(daily.map((k) => ({ surah: +k.split(':')[0], ayah: +k.split(':')[1], text: ayah[k].join(' ') }))))
fs.writeFileSync(path.join(out, 'NOTICE.txt'), `Quran text: Tanzil Quran Text (Uthmani), Copyright (C) 2007-${new Date().getFullYear()} Tanzil Project, https://tanzil.net\nThe text is reproduced verbatim and must not be changed.\nPage and line layout: Madinah mushaf, via the Quran.com API.\nPage fonts: King Fahd Glorious Quran Printing Complex (QCF, version 1), unmodified.\n`)
console.log(`ok: 604 pages, 6236 ayat, ${suras.length} surahs; ${merged} joined words; pages total ${info.reduce((a, s) => a + s.pages, 0).toFixed(2)}`)
