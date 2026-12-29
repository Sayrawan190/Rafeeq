import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { schema } from './db.js'

/** A new copy once a week. The newest ones are kept and older ones deleted. */
const EVERY_DAYS = 7
export const KEEP = 4
const NAME = /^rafeeq-(\d{4}-\d\d-\d\d)\.gz$/
/** In the order they are created, so a table always comes after those it points to. */
const TABLES = [...schema.matchAll(/^create table if not exists (\w+)/gm)].map((m) => m[1])

const listed = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => NAME.test(f)).sort() : []

/** The rows of a copy by table. Throws if the file is damaged or was cut short. */
export function readBackup(file) {
  const lines = gunzipSync(fs.readFileSync(file)).toString().split('\n')
  const [mark, count] = lines.pop().split('\t')
  if (mark !== 'end' || Number(count) !== lines.length) throw new Error('the backup file is not complete')
  const tables = new Map()
  for (const line of lines) {
    const cut = line.indexOf('\t'), name = line.slice(0, cut)
    if (!TABLES.includes(name)) throw new Error(`unknown table in the backup: ${name}`)
    if (!tables.has(name)) tables.set(name, [])
    tables.get(name).push(line.slice(cut + 1))
  }
  return tables
}

/** Writes everything into one file and checks it, and only then deletes the oldest. */
export async function backup(db, dir, now = new Date()) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const lines = await db.tx(async (c) => {
    // One moment for all tables, while people go on using the app.
    await c.query('set transaction isolation level repeatable read, read only')
    const out = []
    for (const t of TABLES) for (const { row } of (await c.query(`select to_json(t)::text as row from ${t} t`)).rows) out.push(`${t}\t${row}`)
    return out
  })
  const file = path.join(dir, `rafeeq-${now.toISOString().slice(0, 10)}.gz`), half = `${file}.part`
  fs.writeFileSync(half, gzipSync([...lines, `end\t${lines.length}`].join('\n')), { mode: 0o600 })
  readBackup(half)
  fs.renameSync(half, file)
  for (const old of listed(dir).slice(0, -KEEP)) fs.rmSync(path.join(dir, old))
  return { file, rows: lines.length }
}

/** Puts a copy into an empty database, or with `replace` in place of what is there. All of it or nothing. */
export async function restore(db, file, { replace = false } = {}) {
  const tables = readBackup(file)
  await db.query(schema)
  await db.tx(async (c) => {
    if ((await c.query('select 1 from users limit 1')).rows.length && !replace) throw new Error('the database is not empty')
    await c.query(`truncate ${TABLES.join(', ')}`)
    for (const t of TABLES) {
      const rows = tables.get(t) ?? []
      if (!rows.length) continue
      // Only the columns the copy has: one added since keeps its default.
      const columns = Object.keys(JSON.parse(rows[0])).map((k) => `"${k.replaceAll('"', '""')}"`).join(', ')
      for (let i = 0; i < rows.length; i += 1000) await c.query(`insert into ${t} (${columns}) overriding system value select ${columns} from json_populate_recordset(null::${t}, $1::json)`, [`[${rows.slice(i, i + 1000).join(',')}]`])
    }
    const { rows: ids } = await c.query("select table_name as t, column_name as c from information_schema.columns where table_schema = current_schema() and is_identity = 'YES'")
    for (const x of ids) if (TABLES.includes(x.t)) await c.query(`select setval(pg_get_serial_sequence('${x.t}', '${x.c}'), coalesce(max(${x.c}), 0) + 1, false) from ${x.t}`)
  })
  return [...tables.values()].reduce((a, r) => a + r.length, 0)
}

/** Makes the weekly copy when it is due. It goes by the date of the newest file, so restarts neither skip nor repeat it. */
export function startBackups({ db, dir, report }) {
  let running = Promise.resolve()
  const check = () => {
    running = (async () => {
      const newest = listed(dir).at(-1)?.match(NAME)[1]
      if (newest && Date.now() - Date.parse(newest) < EVERY_DAYS * 864e5) return
      const { file, rows } = await backup(db, dir)
      console.log(`backup saved: ${file} (${rows} rows)`)
    })().catch((e) => { console.error('backup failed:', e.message); report('النسخ الاحتياطي', e) })
  }
  check()
  const timer = setInterval(check, 6 * 36e5)
  return async () => { clearInterval(timer); await running }
}
