import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { SourceMap } from 'node:module'
import path from 'node:path'

const KEEP_DAYS = 90, KEEP_ROWS = 5000

/** Where it happened, without what would tell how far someone has read (/read/50) or let someone in (an invite token). */
export const cleanPlace = (p) => p.split(/[?#]/)[0].replace(/\/[^/]*\d[^/]*|\/[^/]{25,}/g, '/…').slice(0, 100)

/** "آيفون · Safari · 393x852", from what the browser says about itself. */
export function describeDevice(ua = '', screen = '') {
  const touch = screen.endsWith(' touch')
  const system = /iPhone/.test(ua) ? 'آيفون' : /iPad/.test(ua) || (/Macintosh/.test(ua) && touch) ? 'آيباد' : /Android/.test(ua) ? 'أندرويد' : /Windows/.test(ua) ? 'ويندوز' : /Macintosh/.test(ua) ? 'ماك' : /Linux/.test(ua) ? 'لينكس' : ''
  const browser = /Edg/.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : ''
  return [system, browser, screen.replace(' touch', '')].filter(Boolean).join(' · ')
}

/** Keeps what goes wrong, for the dashboard. The same error again from the same person within an hour raises its count instead of adding a row. */
export function createErrorLog({ db, bg, dist }) {
  const maps = new Map()
  const mapOf = (file) => {
    if (!maps.has(file)) maps.set(file, readFile(path.join(dist, 'assets', `${file}.map`), 'utf8').then((s) => new SourceMap(JSON.parse(s)), () => null))
    return maps.get(file)
  }
  /** Turns places in the built files back into the files they were written in. */
  async function readable(stack) {
    const at = [...stack.matchAll(/(?:https?:\/\/[^\s/()]+)?\/assets\/([\w-]+\.js):(\d+):(\d+)/g)]
    for (const [all, file, line, column] of at.slice(0, 30)) {
      const o = (await mapOf(file))?.findOrigin(Number(line), Number(column))
      if (o?.fileName) stack = stack.replace(all, `${o.fileName.replace(/^(\.\.\/)+/, '')}:${o.lineNumber}:${o.columnNumber}`)
    }
    return stack.replace(/https?:\/\/[^\s/()]+\//g, '')
  }
  return {
    /** source: 'app' for the browser, 'server' for this process. */
    add: ({ source, message, detail = '', place = '', status = null, userId = null, device = '' }) => bg.run(async () => {
      const text = String(message).replaceAll('\0', '').slice(0, 500), stack = (await readable(String(detail))).replaceAll('\0', '').slice(0, 4000)
      const key = createHash('sha256').update([source, place, text.replace(/\d+/g, '0')].join('\n')).digest('hex').slice(0, 16)
      await db.query(`with again as (update errors set times = times + 1, last_at = now(), detail = $4, device = $8
          where id = (select id from errors where key = $1::text and user_id is not distinct from $7::uuid and fixed_at is null and last_at > now() - interval '1 hour' order by id desc limit 1) returning 1)
        insert into errors (key, source, message, detail, place, status, user_id, device)
          select $1::text, $2::text, $3::text, $4::text, $5::text, $6::int, $7::uuid, $8::text where not exists (select 1 from again)`, [key, source, text, stack, place, status, userId, device])
      await db.query(`delete from errors where last_at < now() - make_interval(days => $1) or id <= (select max(id) from errors) - $2::int`, [KEEP_DAYS, KEEP_ROWS])
    }),
  }
}
