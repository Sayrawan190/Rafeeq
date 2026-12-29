// Three made-up people for trying the competition screen: npm run mock, and npm run mock:clear to remove them.
// Only their own rows and their links are written; real accounts' progress is never touched.
import { weekOf } from '../server/duel.js'
import { connect, schema } from '../server/db.js'

if (process.env.NODE_ENV === 'production') { console.error('Not on the live site'); process.exit(1) }
process.loadEnvFile(new URL('../.env', import.meta.url))
const db = connect(process.env.DATABASE_URL)
const d = new Date(), pad = (n) => String(n).padStart(2, '0')
const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const plus = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10)
const week = weekOf(today), dayNo = (Date.parse(today) - Date.parse(week)) / 864e5
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

// tasks: [kind, surah, from, to, day of week]. Finished every past week, and this week up to `until`.
const every = (kind, surah, from, to) => range(0, 6).map((day) => [kind, surah, from, to, day])
const PEOPLE = [
  { // Ahead: linked for three weeks, so there are finished challenges to see.
    username: 'mock_fahd', name: 'فهد', held: range(58, 114), mastered: range(78, 114), part: [2, 1, 200], page: 32, linked: plus(week, -21), until: dayNo,
    tasks: [...every('hifz', 2, 32, 32), ...every('review', 67, 562, 564), ['tathbit', 58, 542, 545, dayNo]],
  },
  { // Behind: linked at the start of this week.
    username: 'mock_sara', name: 'سارة', held: range(93, 114), mastered: [112, 113, 114], part: [36, 1, 40], page: 442, linked: week, until: 1,
    tasks: [['review', 93, 596, 596, 0], ['review', 97, 598, 598, 1], ['hifz', 36, 442, 442, dayNo], ['review', 100, 599, 600, dayNo]],
  },
  { // Has only asked, so there is a request to accept or decline.
    username: 'mock_omar', name: 'عمر', held: [...range(1, 3), ...range(78, 114)], mastered: [1], part: null, page: 77, linked: null, until: dayNo,
    tasks: [['hifz', 4, 77, 78, dayNo], ['review', 2, 2, 11, dayNo]],
  },
]

try {
  await db.query(schema)
  await db.tx(async (c) => {
    const gone = await c.query(`delete from users where google_sub like 'mock:%'`)
    if (process.argv[2] === 'clear') return console.log(`Removed ${gone.rowCount} mock accounts`)
    const { rows: real } = await c.query('select id, username from users where username is not null')
    for (const p of PEOPLE) {
      const { rows: [{ id }] } = await c.query(`insert into users (google_sub, email, name, username, onboarded, last_page, created_at) values ($1, $2, $3, $4, true, $5, $6) returning id`,
        [`mock:${p.username}`, `${p.username}@example.invalid`, p.name, p.username, p.page, plus(week, -28)])
      await c.query(`insert into progress (user_id, surah, status, held_at, mastered_at) select $1, s, case when s = any($3::int[]) then 'mastered' else 'memorized' end, $4::date, case when s = any($3::int[]) then $4::date end from unnest($2::int[]) s`,
        [id, p.held, p.mastered, plus(week, -28)])
      if (p.part) await c.query(`insert into progress (user_id, surah, status, from_ayah, to_ayah) values ($1, $2, 'learning', $3, $4)`, [id, ...p.part])
      for (const [i, [kind, surah, from, to, day]] of p.tasks.entries()) {
        const { rows: [t] } = await c.query('insert into tasks (user_id, kind, surah, from_page, to_page, day, created_at) values ($1, $2, $3, $4, $5, $6, $7) returning id', [id, kind, surah, from, to, day, plus(week, -28)])
        // Leaves the last task of today open, so today's share is not complete.
        const weeks = [-21, -14, -7, ...(day <= p.until && i < p.tasks.length - 1 ? [0] : [])]
        for (const w of weeks) {
          await c.query('insert into task_done (task_id, week, day) values ($1, $2, $3)', [t.id, plus(week, w), plus(week, w + day)])
          if (kind !== 'hifz') await c.query('insert into reviews (user_id, surah, day, task_id, week) values ($1, $2, $3, $4, $5)', [id, surah, plus(week, w + day), t.id, plus(week, w)])
        }
      }
      for (const r of real) {
        await c.query('insert into rivals (user_id, rival_id, created_at) values ($1, $2, $3)', [id, r.id, p.linked ?? new Date()])
        if (p.linked) await c.query('insert into rivals (user_id, rival_id, created_at) values ($1, $2, $3)', [r.id, id, p.linked])
      }
    }
    console.log(`Added ${PEOPLE.map((p) => p.username).join(', ')} for ${real.map((r) => r.username).join(', ') || 'nobody yet'}`)
  })
} finally { await db.close() }
