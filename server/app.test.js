import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { buildApp } from './app.js'
import { backup, KEEP, readBackup, restore, startBackups } from './backup.js'
import { connect, schema } from './db.js'
import { weekOf } from './duel.js'
import { googleAuth } from './google.js'
import { isPushService, pushKeys } from './notify.js'

let app, pg, db
let sent = [] // notifications that would have gone out
let gone = null // an endpoint the browser has dropped
let claims // what the fake Google answers with
const google = googleAuth({ GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'secret' }, async (url, { body }) => {
  assert.equal(body.get('client_secret'), 'secret')
  assert.equal(body.get('redirect_uri'), 'https://rafeeq.test/api/auth/google/callback')
  return Response.json({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x` })
})
const today = new Date().toISOString().slice(0, 10)

before(async () => {
  pg = new PGlite()
  await pg.exec(schema)
  await pg.exec(schema) // safe to run on every start
  db = { query: (s, p) => pg.query(s, p), tx: (fn) => pg.transaction(fn) }
  app = await buildApp({ db, secureCookie: false, authLimit: 1000, adminPassword: 'open sesame 1', adminLimit: 6, google, appUrl: 'https://rafeeq.test',
    push: { publicKey: 'key', send: async (s, m) => { if (s.endpoint === gone) throw Object.assign(new Error('gone'), { statusCode: 410 }); sent.push({ to: s.endpoint.split('/').at(-1), ...m }) } } })
})
after(async () => { await app.close(); await pg.close() })

// Walks through Google sign-in as a browser would. `change` alters what Google or the browser sends.
async function viaGoogle(person, change = {}) {
  const start = await app.inject({ url: '/api/auth/google' })
  const to = new URL(start.headers.location)
  assert.equal(to.origin, 'https://accounts.google.com')
  claims = { iss: 'https://accounts.google.com', aud: 'client', exp: Date.now() / 1000 + 60, nonce: to.searchParams.get('nonce'), email_verified: true, given_name: 'مستخدم', ...person, ...change.claims }
  const end = await app.inject({ url: `/api/auth/google/callback?${change.query ?? `code=c&state=${to.searchParams.get('state')}`}`, cookies: change.noCookie ? {} : { rafeeq_google: start.cookies[0].value } })
  const session = end.cookies.find((c) => c.name === 'rafeeq_session')
  const c = async (method, url, payload, headers = {}) => {
    const r = await app.inject({ method, url: '/api' + url, payload, headers: { cookie: session ? `rafeeq_session=${session.value}` : '', 'x-today': today, ...headers } })
    return { status: r.statusCode, body: r.json() }
  }
  return { to: end.headers.location, session, c }
}
let n = 0
async function user() {
  const { c } = await viaGoogle({ sub: `u${++n}`, email: `u${n}@example.com` })
  return { c }
}
/** A weekly task's day in this week, 0 being Saturday. */
const on = (day) => ({ date: new Date(Date.parse(weekOf(today)) + day * 864e5).toISOString().slice(0, 10), repeats: true })
const surah = (s, i) => s.progress.find((p) => p.surah === i)

test('weeks start on Saturday', () => {
  assert.equal(weekOf('2026-12-26'), '2026-12-26')
  assert.equal(weekOf('2026-12-28'), '2026-12-26')
  assert.equal(weekOf('2027-01-01'), '2026-12-26')
})

test('first Google sign-in creates the account, later ones find it', async () => {
  const a = await viaGoogle({ sub: 'g1', email: 'New@Gmail.com', given_name: 'سارة' })
  assert.deepEqual([a.to, a.session.httpOnly, a.session.sameSite], ['/home', true, 'Lax'])
  const { user: me, ...rest } = (await a.c('PUT', '/bookmarks/9', { on: true })).body
  assert.deepEqual([me.email, me.name, rest.bookmarks], ['new@gmail.com', 'سارة', [9]])
  await a.c('PATCH', '/me', { name: 'اسم جديد' })
  // Same person on another device, with a changed address: same data, and the chosen name stays.
  const b = await viaGoogle({ sub: 'g1', email: 'renamed@gmail.com', given_name: 'سارة' })
  const again = (await b.c('GET', '/state')).body
  assert.deepEqual([again.user.email, again.user.name, again.bookmarks], ['renamed@gmail.com', 'اسم جديد', [9]])
  // Another Google account that now has the old address gets its own, empty account.
  assert.deepEqual((await (await viaGoogle({ sub: 'g2', email: 'renamed@gmail.com' })).c('GET', '/state')).body.bookmarks, [])
  await a.c('POST', '/auth/logout')
  assert.equal((await a.c('GET', '/state')).status, 401)
  assert.equal((await b.c('GET', '/state')).status, 200)
})

test('forged, stale or cancelled sign-ins get no session', async () => {
  const p = { sub: 'g9', email: 'bad@gmail.com' }
  for (const change of [{ query: 'code=c&state=wrong' }, { query: '' }, { noCookie: true }, { claims: { nonce: 'x' } }, { claims: { aud: 'x' } }, { claims: { iss: 'https://evil.test' } }, { claims: { exp: 1 } }, { claims: { email_verified: false } }]) {
    const r = await viaGoogle(p, change)
    assert.deepEqual([r.to, r.session], ['/?error=google', undefined], JSON.stringify(change))
  }
  assert.equal((await viaGoogle(p, { query: 'error=access_denied' })).to, '/')
  assert.equal((await pg.query("select 1 from users where google_sub = 'g9'")).rows.length, 0)
  assert.equal(googleAuth({}), null)
  for (const url of ['login', 'signup', 'forgot', 'reset']) assert.equal((await app.inject({ method: 'POST', url: `/api/auth/${url}`, payload: {} })).statusCode, 404)
})

test('surah status and dates', async () => {
  const { c } = await user()
  let s = (await c('PUT', '/progress', { surahs: [78, 79], status: 'memorized' })).body
  assert.equal(surah(s, 78).heldAt, today)
  s = (await c('PATCH', '/progress/78', { heldAt: '2020-01-05' })).body
  assert.equal(surah(s, 78).heldAt, '2020-01-05')
  s = (await c('PUT', '/progress', { surahs: [78], status: 'mastered' })).body
  assert.equal(surah(s, 78).heldAt, '2020-01-05')
  assert.equal(surah(s, 78).masteredAt, today)
  s = (await c('PATCH', '/progress/78', { note: 'متشابه' })).body
  assert.equal(surah(s, 78).note, 'متشابه')
  s = (await c('PUT', '/progress', { surahs: [78], status: 'learning' })).body
  assert.deepEqual([surah(s, 78).heldAt, surah(s, 78).masteredAt, surah(s, 78).note], [null, null, 'متشابه'])
  assert.equal((await c('PATCH', '/progress/79', { heldAt: '2999-01-01' })).status, 400)
  assert.equal((await c('PATCH', '/progress/79', { heldAt: '2024-02-31' })).status, 400)
  assert.equal((await c('PUT', '/progress', { surahs: [115], status: 'mastered' })).status, 400)
})

test('a surah unmarked by mistake gets its dates back within a week', async () => {
  const { c } = await user()
  const put = async (status) => surah((await c('PUT', '/progress', { surahs: [78], status })).body, 78)
  await put('mastered')
  await c('PATCH', '/progress/78', { heldAt: '2020-01-05' })
  await c('PATCH', '/progress/78', { masteredAt: '2021-02-03' })
  assert.deepEqual([(await put('none')).heldAt, (await put('learning')).masteredAt], [null, null])
  let p = await put('memorized')
  assert.deepEqual([p.heldAt, p.masteredAt], ['2020-01-05', null])
  p = await put('mastered')
  assert.deepEqual([p.heldAt, p.masteredAt], ['2020-01-05', '2021-02-03'])
  await put('none')
  await pg.query('update progress set left_on = left_on - 7 where surah = 78 and left_on is not null')
  p = await put('mastered')
  assert.deepEqual([p.heldAt, p.masteredAt], [today, today])
})

test('dates have to make sense', async () => {
  const { c } = await user()
  const set = async (d) => (await c('PATCH', '/progress/1', d)).status
  await c('PUT', '/progress', { surahs: [1], status: 'mastered' })
  assert.deepEqual([await set({ heldAt: '0002-03-15' }), await set({ heldAt: '1899-12-31' }), await set({ masteredAt: '2020-01-01' })], [400, 400, 400])
  assert.deepEqual([await set({ heldAt: '2019-01-01' }), await set({ masteredAt: '2020-01-01' }), await set({ heldAt: '2020-01-02' })], [200, 200, 400])
  // Memorized before the app: that date is not known, so it cannot be too late.
  await c('POST', '/setup', { surahs: [2], parts: [] })
  await c('PUT', '/progress', { surahs: [2], status: 'mastered' })
  assert.equal((await c('PATCH', '/progress/2', { masteredAt: '2018-01-01' })).status, 200)
})

test('reviewed today counts once and can be taken back', async () => {
  const { c } = await user()
  const all = await Promise.all([1, 2, 3].map(() => c('POST', '/progress/2/review')))
  assert.deepEqual(all.map((r) => r.status), [200, 200, 200])
  let p = surah((await c('GET', '/state')).body, 2)
  assert.deepEqual([p.reviews, p.marked, p.lastReview], [1, true, today])
  // A review that came from a task is not the mark's to remove.
  const { tasks } = (await c('POST', '/tasks', { kind: 'review', surah: 2, from: 2, to: 2, ...on(0) })).body
  await c('PUT', `/tasks/${tasks[0].id}/done`, { done: true })
  p = surah((await c('DELETE', '/progress/2/review')).body, 2)
  assert.deepEqual([p.reviews, p.marked], [1, false])
})

test('undoing a hifz tick puts the surah back, unless something else keeps it', async () => {
  const { c } = await user()
  const add = async (page) => (await c('POST', '/tasks', { kind: 'hifz', surah: 2, from: page, to: page, ...on(0) })).body.tasks.find((t) => t.from === page).id
  const tick = async (id, done) => surah((await c('PUT', `/tasks/${id}/done`, { done })).body, 2).status
  const a = await add(2), b = await add(3)
  assert.deepEqual([await tick(a, true), await tick(a, false)], ['learning', 'none'])
  assert.deepEqual([await tick(a, true), await tick(b, true), await tick(a, false), await tick(b, false)], ['learning', 'learning', 'learning', 'none'])
  // A part noted by hand, or a status chosen by hand, stays.
  await tick(a, true)
  await c('PUT', '/progress/2/part', { from: 1, to: 5 })
  assert.equal(await tick(a, false), 'learning')
  await c('PUT', '/progress', { surahs: [2], status: 'none' })
  await tick(a, true)
  for (const status of ['memorized', 'learning']) await c('PUT', '/progress', { surahs: [2], status })
  assert.equal(await tick(a, false), 'learning')
})

test('a task planned for another week cannot be ticked now', async () => {
  const { c } = await user()
  await c('POST', '/tasks', { kind: 'hifz', surah: 2, from: 2, to: 2, ...on(14), repeats: false })
  await c('POST', '/tasks', { kind: 'hifz', surah: 2, from: 3, to: 3, ...on(14) })
  const { rows } = await pg.query("select id from tasks where starts is not null and user_id = (select user_id from tasks order by created_at desc limit 1)")
  assert.equal(rows.length, 2)
  for (const { id } of rows) assert.equal((await c('PUT', `/tasks/${id}/done`, { done: true })).status, 409)
})

test('odd input is refused, not a server failure', async () => {
  const { c } = await user()
  const id = '-'.repeat(36), screen = '393x852'
  const answers = await Promise.all([
    c('PATCH', '/me', { name: 'a\0b' }), c('PATCH', '/progress/1', { note: 'a\0b' }), c('POST', '/feedback', { kind: 'idea', body: 'a\0b', screen }),
    c('PUT', `/tasks/${id}/done`, { done: true }), c('PUT', `/tasks/${id}/move`, { date: today }), c('DELETE', `/tasks/${id}`), c('GET', '/history?from=0000-01-01&to=0000-01-20'),
  ])
  assert.deepEqual(answers.map((r) => r.status), Array(7).fill(400))
  const { c: a } = await admin()
  assert.deepEqual([(await a('PUT', '/feedback/99999999999999999999', { done: true })).status, (await a('GET', '/users?q=%00')).status], [400, 400])
})

test('days follow the user, not the clock of the database', async () => {
  const { c } = await user()
  // Just after midnight where the user is, the day before at the server: added for today, so not missed yesterday.
  const day = weekOf(today), { tasks } = (await c('POST', '/tasks', { kind: 'review', surah: 1, from: 1, to: 1, ...on(0) })).body
  await pg.query('update tasks set created_at = $2, created_day = $3 where id = $1', [tasks[0].id, `${day}T22:30:00Z`, new Date(Date.parse(day) + 864e5).toISOString().slice(0, 10)])
  assert.equal((await c('GET', `/history?from=${day}&to=${day}`)).body.items.some((i) => i.type === 'missed'), false)
})

test('losing the database in the middle of a transaction fails that request only', async () => {
  // Just enough of PostgreSQL's protocol to accept a connection, then drop it.
  const message = (type, body = Buffer.alloc(0)) => { const h = Buffer.alloc(5); h.write(type); h.writeInt32BE(body.length + 4, 1); return Buffer.concat([h, body]) }
  const ready = message('Z', Buffer.from('I'))
  const server = net.createServer((s) => {
    let greeted = false
    s.on('error', () => {})
    s.on('data', (d) => {
      if (!greeted) { greeted = true; return s.write(Buffer.concat([message('R', Buffer.alloc(4)), ready])) }
      if (d.includes('drop')) return s.resetAndDestroy()
      if (d[0] === 0x58) return s.end() // goodbye
      s.write(Buffer.concat([message('C', Buffer.from('OK\0')), ready]))
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const lost = connect(`postgres://u:p@127.0.0.1:${server.address().port}/x`)
  await assert.rejects(lost.tx((c) => c.query('drop')))
  await lost.tx((c) => c.query('fine'))
  await lost.close()
  server.close()
})

test('a backup holds everything, replaces the oldest, and can be put back', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rafeeq-'))
  const fill = new PGlite(), empty = { query: (s, p) => p ? fill.query(s, p) : fill.exec(s).then((r) => r.at(-1)), tx: (fn) => fill.transaction(fn) }
  try {
    const { c } = await user()
    await c('PUT', '/progress', { surahs: [36], status: 'mastered' })
    await c('PATCH', '/progress/36', { note: 'سطر\nثانٍ "مع" \\ و\tمسافة' })
    await c('POST', '/feedback', { kind: 'idea', body: 'فكرة', screen: '393x852' })
    for (let i = 0; i <= KEEP; i++) await backup(db, dir, new Date(Date.UTC(2026, 0, 1 + i * 7)))
    const files = fs.readdirSync(dir)
    assert.equal(files.length, KEEP)
    assert.equal(files[0], 'rafeeq-2026-01-08.gz')
    const file = path.join(dir, files.at(-1))
    assert.equal(readBackup(file).get('users').length, (await pg.query('select 1 from users')).rows.length)

    await restore(empty, file)
    const dump = async (x) => { const out = {}; for (const [, t] of schema.matchAll(/^create table if not exists (\w+)/gm)) out[t] = (await x.query(`select to_json(t)::text as r from ${t} t order by 1`)).rows; return out }
    assert.deepEqual(await dump(fill), await dump(pg))
    // New rows go on after the restored ones.
    await fill.query("insert into feedback (user_id, kind, body) select id, 'idea', 'x' from users limit 1")
    await assert.rejects(restore(empty, file), /not empty/)
    await restore(empty, file, { replace: true })
    assert.deepEqual(await dump(fill), await dump(pg))

    // Cut short or damaged: refused, and what is there stays.
    fs.writeFileSync(path.join(dir, 'half.gz'), fs.readFileSync(file).subarray(0, 200))
    await assert.rejects(restore(empty, path.join(dir, 'half.gz'), { replace: true }))
    assert.deepEqual(await dump(fill), await dump(pg))

    // The weekly check: due now, then not again. A failure is reported and deletes nothing.
    const failures = [], names = () => fs.readdirSync(dir).filter((f) => f.startsWith('rafeeq'))
    await startBackups({ db: { tx: async () => { throw new Error('down') } }, dir, report: (...x) => failures.push(x) })()
    assert.deepEqual([failures.length, names()], [1, files])
    await startBackups({ db, dir, report: assert.fail })()
    const after = names()
    assert.deepEqual([after.length, after.at(-1)], [KEEP, `rafeeq-${new Date().toISOString().slice(0, 10)}.gz`])
    await startBackups({ db: null, dir, report: assert.fail })()
  } finally { await fill.close(); fs.rmSync(dir, { recursive: true }); await pg.query('delete from feedback') }
})

test('surahs memorized before the app are held, but are not today\'s work', async () => {
  const { c } = await user()
  const put = async (surahs, status) => (await c('PUT', '/progress', { surahs, status })).body
  const setup = async (surahs, parts = []) => (await c('POST', '/setup', { surahs, parts })).body
  const held = async () => (await c('GET', `/history?from=${today}&to=${today}`)).body.items.filter((i) => i.type === 'held').map((i) => i.surah)
  await put([3], 'memorized')
  let s = await setup([2, 3])
  // Al-Baqarah is old; surah 3 was already memorized here and stays today's.
  assert.deepEqual([surah(s, 2).status, surah(s, 2).before, surah(s, 3).before], ['memorized', true, false])
  assert.deepEqual(await held(), [3])
  // Mastering it now is new, having memorized it is not.
  s = await put([2], 'mastered')
  assert.deepEqual([surah(s, 2).before, surah(s, 2).masteredAt], [true, today])
  // Knowing the real date turns it into a dated entry; a note alone does not.
  s = (await c('PATCH', '/progress/2', { note: 'x' })).body
  assert.equal(surah(s, 2).before, true)
  s = (await c('PATCH', '/progress/2', { heldAt: '2015-06-01' })).body
  assert.deepEqual([surah(s, 2).before, surah(s, 2).heldAt], [false, '2015-06-01'])
  await setup([4])
  assert.equal(surah(await put([4], 'none'), 4).before, false)
  // Back by mistake within a week, it is an old one again; later on it is new work.
  assert.equal(surah(await put([4], 'memorized'), 4).before, true)
  await put([4], 'none')
  await pg.query('update progress set left_on = left_on - 7 where surah = 4 and left_on is not null')
  assert.equal(surah(await put([4], 'memorized'), 4).before, false)
  assert.deepEqual(await held(), [3, 4])
})

test('setup takes whole surahs and parts, and a part can grow to the whole surah', async () => {
  const { c } = await user(), rival = await user()
  const setup = (surahs, parts) => c('POST', '/setup', { surahs, parts })
  const part = (s, n) => [surah(s, n).status, surah(s, n).from, surah(s, n).to]
  assert.equal((await c('GET', '/state')).body.user.onboarded, false)
  for (const bad of [[[], [{ surah: 1, from: 1, to: 8 }]], [[], [{ surah: 2, from: 9, to: 3 }]], [[2], [{ surah: 2, from: 1, to: 3 }]], [[], [{ surah: 2, from: 1, to: 3 }, { surah: 2, from: 5, to: 6 }]], [[115], []]]) assert.equal((await setup(...bad)).status, 400, JSON.stringify(bad))
  assert.equal((await c('GET', '/state')).body.user.onboarded, false)
  let s = (await setup([112], [{ surah: 2, from: 1, to: 141 }, { surah: 114, from: 1, to: 6 }])).body
  assert.equal(s.user.onboarded, true)
  assert.deepEqual([part(s, 2), part(s, 114), part(s, 112)], [['learning', 1, 141], ['memorized', null, null], ['memorized', null, null]])
  assert.deepEqual([surah(s, 2).heldAt, surah(s, 114).before], [null, true])
  // The first juz of Al-Baqarah counts in the competition as its pages, not as a surah.
  await c('PATCH', '/me', { username: 'part_a' }); await rival.c('PATCH', '/me', { username: 'part_b' })
  await rival.c('PUT', '/rivals/part_a')
  const { me } = (await c('PUT', '/rivals/part_b')).body
  assert.equal(me.surahs, 2)
  assert.ok(me.heldPages > 20 && me.heldPages < 21, String(me.heldPages))
  // It never lowers what is already memorized.
  assert.deepEqual(part((await setup([], [{ surah: 112, from: 1, to: 2 }])).body, 112), ['memorized', null, null])
  const grow = (n, from, to) => c('PUT', `/progress/${n}/part`, { from, to })
  assert.deepEqual(part((await grow(2, 1, 200)).body, 2), ['learning', 1, 200])
  assert.deepEqual(part((await c('PUT', '/progress', { surahs: [2], status: 'learning' })).body, 2), ['learning', 1, 200])
  assert.equal((await grow(2, 1, 287)).status, 400)
  assert.deepEqual(part((await grow(112, 1, 2)).body, 112), ['memorized', null, null])
  s = (await grow(2, 1, 286)).body
  assert.deepEqual([part(s, 2), surah(s, 2).heldAt, surah(s, 2).before], [['memorized', null, null], today, false])
  await setup([], [{ surah: 3, from: 1, to: 9 }])
  assert.deepEqual(part((await c('PUT', '/progress', { surahs: [3], status: 'none' })).body, 3), ['none', null, null])
})

test('weekly tasks count once, undo cleanly and keep history', async () => {
  const { c } = await user()
  const add = (kind) => c('POST', '/tasks', { kind, surah: 78, from: 582, to: 583, ...on(0) })
  await add('hifz')
  let s = (await add('review')).body
  const [hifz, review] = s.tasks
  s = (await c('PUT', `/tasks/${hifz.id}/done`, { done: true })).body
  assert.equal(surah(s, 78).status, 'learning')
  await c('PUT', `/tasks/${review.id}/done`, { done: true })
  s = (await c('PUT', `/tasks/${review.id}/done`, { done: true })).body
  assert.equal(surah(s, 78).reviews, 1)
  assert.deepEqual(s.activity, [today])
  s = (await c('PUT', `/tasks/${review.id}/done`, { done: false })).body
  assert.equal(surah(s, 78).reviews, 0)
  assert.equal(s.tasks.find((t) => t.id === review.id).done, false)
  s = (await c('DELETE', `/tasks/${hifz.id}`)).body
  assert.equal(s.tasks.length, 1)
  assert.deepEqual(s.activity, [today])
  assert.equal((await c('POST', '/tasks', { kind: 'hifz', surah: 78, from: 1, to: 2, ...on(0) })).status, 400)
  assert.equal((await c('POST', '/tasks', { kind: 'hifz', surah: 78, from: 583, to: 582, ...on(0) })).status, 400)
})

test('the same task is added once per day', async () => {
  const { c } = await user()
  const task = { kind: 'review', surah: 78, from: 582, to: 583, ...on(3) }
  const add = (change) => c('POST', '/tasks', { ...task, ...change })
  assert.deepEqual((await Promise.all([add(), add(), add()])).map((r) => r.status).sort(), [200, 409, 409])
  for (const change of [on(4), { kind: 'hifz' }, { to: 582 }]) assert.equal((await add(change)).status, 200)
  const { tasks } = (await c('GET', '/state')).body
  assert.equal(tasks.length, 4)
  // Once deleted it can be added again.
  await c('DELETE', `/tasks/${tasks.find((t) => t.day === 3 && t.kind === 'review' && t.to === 583).id}`)
  assert.equal((await add()).status, 200)
})

test('a task moves to another day, with this week\'s tick and without changing the past', async () => {
  const { c } = await user(), other = await user()
  const shift = (n) => on(n).date
  const add = async (surah, page, day) => (await c('POST', '/tasks', { kind: 'review', surah, from: page, to: page, ...on(day) })).body.tasks.find((t) => t.surah === surah && t.day === day).id
  const move = (id, n, who = c) => who('PUT', `/tasks/${id}/move`, { date: shift(n) })
  const a = await add(1, 1, 0), b = await add(78, 582, 2)
  await pg.query('update tasks set created_day = $2 where id = any($1)', [[a, b], shift(-7)])
  await c('PUT', `/tasks/${a}/done`, { done: true })
  await move(a, 5)
  let s = (await move(b, 5)).body
  assert.deepEqual(s.tasks.map((t) => [t.surah, t.day, t.date, t.done]).sort((x, y) => x[0] - y[0]), [[1, 5, shift(5), true], [78, 5, shift(5), false]])
  assert.equal(surah(s, 1).reviews, 1)
  // The tick can still be taken back, along with its review.
  assert.equal(surah((await c('PUT', `/tasks/${s.tasks.find((t) => t.surah === 1).id}/done`, { done: false })).body, 1), undefined)
  // Last week they were due on their old days.
  const { items } = (await c('GET', `/history?from=${shift(-7)}&to=${shift(-1)}`)).body
  assert.deepEqual(items.map((i) => [i.day, i.type, i.surah]), [[shift(-7), 'missed', 1], [shift(-5), 'missed', 78]])
  // Refused when the same task is there already, and then nothing changes.
  const twin = await add(78, 582, 1)
  assert.equal((await move(twin, 5)).status, 409)
  assert.equal((await c('GET', '/state')).body.tasks.find((t) => t.id === twin).day, 1)
  // From Friday to the next Saturday leaves this week.
  s = (await move(twin, 7)).body
  assert.equal(s.tasks.length, 2)
  assert.deepEqual((await c('GET', `/history?from=${shift(7)}&to=${shift(14)}`)).body.items.filter((i) => i.day === shift(7) || i.day === shift(14)).map((i) => [i.day, i.type, i.surah]), [[shift(7), 'planned', 78], [shift(14), 'planned', 78]])
  assert.equal((await move(s.tasks[0].id, 3, other.c)).status, 404)
  for (const date of [shift(-1), shift(500), '2026-02-31']) assert.equal((await c('PUT', `/tasks/${s.tasks[0].id}/move`, { date })).status, 400, date)
})

test('tasks can be planned ahead, once or every week from a date', async () => {
  const { c } = await user()
  const add = (n, repeats, change) => c('POST', '/tasks', { kind: 'hifz', surah: 78, from: 582, to: 582, date: on(n).date, repeats, ...change })
  const planned = async (from, to) => (await c('GET', `/history?from=${on(from).date}&to=${on(to).date}`)).body.items.map((i) => [i.day, i.type, i.from, i.repeats])
  const at = (n) => on(n).date
  // Next week, once: not in this week's schedule, not in the week after.
  assert.deepEqual((await add(9, false)).body.tasks, [])
  // Every week, starting the week after next.
  assert.deepEqual((await add(16, true, { from: 583, to: 583 })).body.tasks, [])
  assert.deepEqual(await planned(7, 27), [[at(9), 'planned', 582, false], [at(16), 'planned', 583, true], [at(23), 'planned', 583, true]])
  // The same task twice on one day is refused, whichever kind came first.
  for (const [n, repeats, change, status] of [[9, false, {}, 409], [9, true, {}, 409], [16, false, {}, 200], [23, false, { from: 583, to: 583 }, 409], [9, true, { from: 583, to: 583 }, 409], [9, false, { from: 583, to: 583 }, 200]]) assert.equal((await add(n, repeats, change)).status, status, JSON.stringify([n, repeats, change]))
  for (const n of [-1, 500]) assert.equal((await add(n, true)).status, 400)
  // In its own week it is in the schedule. Once past it was missed that week only.
  assert.deepEqual((await add(4, false, { surah: 1, from: 1, to: 1 })).body.tasks.map((t) => [t.date, t.repeats]), [[at(4), false]])
  await pg.query("update tasks set starts = starts - 14, created_day = created_day - 30 where from_page = 582 and not repeats and starts = $1", [at(9)])
  assert.deepEqual((await planned(-7, -1)).map((i) => i.slice(0, 3)), [[at(-5), 'missed', 582]])
  assert.deepEqual((await planned(-14, -8)), [])
})

test('one user cannot touch another user\'s data', async () => {
  const a = await user(), b = await user()
  const { id } = (await a.c('POST', '/tasks', { kind: 'review', surah: 1, from: 1, to: 1, ...on(3) })).body.tasks[0]
  assert.equal((await b.c('PUT', `/tasks/${id}/done`, { done: true })).status, 404)
  await b.c('DELETE', `/tasks/${id}`)
  assert.equal((await a.c('GET', '/state')).body.tasks.length, 1)
  assert.equal((await b.c('GET', '/state')).body.tasks.length, 0)
})

test('profile, bookmarks, cross-site requests', async () => {
  const { c } = await user()
  let s = (await c('PATCH', '/me', { phone: '0512345678', theme: 'dark', goal: 2.5, lastPage: 50 })).body
  assert.deepEqual([s.user.phone, s.user.theme, s.user.goal, s.user.lastPage, s.user.name], ['0512345678', 'dark', 2.5, 50, 'مستخدم'])
  assert.equal((await c('PATCH', '/me', { phone: 'abc' })).status, 400)
  await c('PUT', '/bookmarks/7', { on: true })
  s = (await c('PUT', '/bookmarks/7', { on: true })).body
  assert.deepEqual(s.bookmarks, [7])
  s = (await c('PUT', '/bookmarks/7', { on: false })).body
  assert.deepEqual(s.bookmarks, [])
  assert.equal((await c('PUT', '/bookmarks/9', { on: true }, { 'sec-fetch-site': 'cross-site' })).status, 403)
})

test('usernames are unique whatever their case', async () => {
  const a = await user(), b = await user()
  assert.equal((await a.c('GET', '/state')).body.user.username, null)
  assert.equal((await a.c('PATCH', '/me', { username: 'Abo_Fahd1' })).body.user.username, 'abo_fahd1')
  const taken = await b.c('PATCH', '/me', { username: 'ABO_FAHD1' })
  assert.deepEqual([taken.status, taken.body.error], [409, 'هذا الاسم مأخوذ، جرّب غيره'])
  for (const bad of ['ab', 'a b c', 'أحمد', 'a-b-c', 'x'.repeat(21), '']) assert.equal((await b.c('PATCH', '/me', { username: bad })).status, 400, bad)
  // Saving anything else keeps the username, and so does saving it again.
  assert.equal((await a.c('PATCH', '/me', { username: 'abo_fahd1', theme: 'dark' })).body.user.username, 'abo_fahd1')
  assert.equal((await a.c('PATCH', '/me', { goal: 3 })).body.user.username, 'abo_fahd1')
})

test('rivals see each other\'s progress and nothing private', async () => {
  const a = await user(), b = await user()
  await a.c('PATCH', '/me', { username: 'rival_a' })
  await b.c('PATCH', '/me', { username: 'rival_b', phone: '0512345678', lastPage: 50 })
  await b.c('PUT', '/progress', { surahs: [1, 112], status: 'memorized' })
  await b.c('PUT', '/progress', { surahs: [1], status: 'mastered' })
  await b.c('PATCH', '/progress/1', { note: 'سر' })
  await b.c('POST', '/progress/112/review')
  const day = (Date.parse(today) - Date.parse(weekOf(today))) / 864e5
  let tasks
  for (const [from, to, at] of [[582, 583, day], [583, 583, day], [582, 582, (day + 1) % 7]]) tasks = (await b.c('POST', '/tasks', { kind: 'hifz', surah: 78, from, to, ...on(at) })).body.tasks
  await b.c('PUT', `/tasks/${tasks.find((t) => t.from === 582 && t.to === 583).id}/done`, { done: true })

  assert.deepEqual((await a.c('GET', '/rivals')).body.rivals, [])
  // Asking shows nothing until the other side agrees.
  const asked = (await a.c('PUT', '/rivals/Rival_B')).body
  assert.deepEqual([asked.rivals, asked.incoming, asked.outgoing], [[], [], ['rival_b']])
  const got = (await b.c('GET', '/rivals')).body
  assert.deepEqual([got.rivals, got.incoming, got.outgoing], [[], [{ username: 'rival_a', name: 'مستخدم' }], []])
  assert.deepEqual([(await b.c('GET', '/state')).body.requests, (await a.c('GET', '/state')).body.requests], [1, 0])
  assert.deepEqual((await b.c('PUT', '/rivals/rival_a')).body.rivals.map((r) => r.username), ['rival_a'])
  assert.equal((await b.c('GET', '/state')).body.requests, 0)
  const { me, rivals, incoming, outgoing } = (await a.c('GET', '/rivals')).body
  assert.deepEqual([incoming, outgoing], [[], []])
  const pages = JSON.parse(fs.readFileSync(new URL('../shared/surahs.json', import.meta.url), 'utf8'))
  assert.deepEqual([me.username, me.surahs, me.streak, me.ward], ['rival_a', 0, 0, { done: 0, total: 0 }])
  assert.deepEqual(rivals, [{ username: 'rival_b', name: 'مستخدم', lastPage: 50, ward: { done: 1, total: 2 }, pages: { today: 2, week: 2 }, reviewedToday: 1,
    streak: 1, surahs: 2, mastered: 1, heldPages: pages[0].pages + pages[111].pages,
    duel: { mine: 0, theirs: 8, last: null, wins: 0, losses: 0 } }])

  assert.equal((await a.c('PUT', '/rivals/rival_b')).body.rivals.length, 1)
  assert.equal((await a.c('PUT', '/rivals/rival_a')).status, 400)
  assert.equal((await a.c('PUT', '/rivals/nobody_here')).status, 404)
  // A rename does not lose the rival.
  await b.c('PATCH', '/me', { username: 'rival_c' })
  assert.equal((await a.c('GET', '/rivals')).body.rivals[0].username, 'rival_c')
  // Either side can end it, for both.
  assert.deepEqual((await a.c('DELETE', '/rivals/rival_c')).body.rivals, [])
  const gone = (await b.c('GET', '/rivals')).body
  assert.deepEqual([gone.rivals, gone.incoming, gone.outgoing], [[], [], []])
  // Declining clears the request.
  await a.c('PUT', '/rivals/rival_c')
  await b.c('DELETE', '/rivals/rival_a')
  assert.deepEqual((await a.c('GET', '/rivals')).body.outgoing, [])
  assert.equal((await app.inject({ url: '/api/rivals' })).statusCode, 401)
})

test('invite links connect both sides, once opened by someone else and in time', async () => {
  const a = await user(), b = await user(), c = await user()
  await a.c('PATCH', '/me', { username: 'inviter' })
  const { token } = (await a.c('POST', '/invites')).body
  assert.equal((await a.c('POST', `/invites/${token}/accept`)).status, 400)
  assert.equal((await b.c('POST', `/invites/${token}/accept`)).status, 400) // no username yet
  await b.c('PATCH', '/me', { username: 'invited' })
  assert.deepEqual((await b.c('GET', `/invites/${token}`)).body, { name: 'مستخدم', username: 'inviter' })
  assert.deepEqual((await b.c('GET', '/rivals')).body.rivals, [])
  assert.deepEqual((await b.c('POST', `/invites/${token}/accept`)).body.rivals.map((r) => r.username), ['inviter'])
  assert.deepEqual((await a.c('GET', '/rivals')).body.rivals.map((r) => r.username), ['invited'])
  // Knowing the username is not enough to make a link.
  await c.c('PATCH', '/me', { username: 'stranger' })
  assert.equal((await c.c('GET', `/invites/${'x'.repeat(43)}`)).status, 404)
  assert.equal((await c.c('GET', '/invites/inviter')).status, 400)
  await pg.query("update invites set expires_at = now() - interval '1 minute'")
  assert.equal((await c.c('POST', `/invites/${token}/accept`)).status, 404)
})

test('the weekly challenge counts points since both agreed', async () => {
  const a = await user(), b = await user()
  await a.c('PATCH', '/me', { username: 'duel_a' }); await b.c('PATCH', '/me', { username: 'duel_b' })
  await a.c('PUT', '/rivals/duel_b'); await b.c('PUT', '/rivals/duel_a')
  const shift = (n) => new Date(Date.parse(weekOf(today)) + n * 864e5).toISOString().slice(0, 10)
  const add = async (who, kind, to) => (await who.c('POST', '/tasks', { kind, surah: 2, from: 2, to, ...on(0) })).body.tasks.at(-1).id
  const hifz = await add(a, 'hifz', 2), tathbit = await add(b, 'tathbit', 4), review = await add(b, 'review', 5) // 4, 6 and 4 points
  const did = (id, week, day = week) => pg.query('insert into task_done (task_id, week, day) values ($1, $2, $3)', [id, shift(week), shift(day)])
  await did(hifz, -28); await did(tathbit, -21, -21) // before they agreed, on the 20th day back
  await did(review, -21, -20); await did(hifz, -14); await did(hifz, -7); await did(review, -7); await did(tathbit, 0)
  await pg.query("update rivals set created_at = $1 where user_id in (select id from users where username like 'duel__')", [`${shift(-20)}T12:00:00Z`])
  const of = async (who) => (await who.c('GET', '/rivals')).body.rivals[0].duel
  // Weeks: 0-4 lost, 4-0 won, 4-4 drawn, and 0-6 still open.
  assert.deepEqual(await of(a), { mine: 0, theirs: 6, last: { mine: 4, theirs: 4 }, wins: 1, losses: 1 })
  assert.deepEqual(await of(b), { mine: 6, theirs: 0, last: { mine: 4, theirs: 4 }, wins: 1, losses: 1 })
})

const device = (id, more) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, p256dh: 'p'.repeat(87), auth: 'a'.repeat(22), tz: 'Asia/Riyadh', ...more })
/** Everything sent since the last call. */
const mail = async () => { await app.notifier.settled(); const m = sent; sent = []; return m }
async function named(username, id = username) {
  const { c } = await user()
  await c('PATCH', '/me', { username, name: username })
  await c('POST', '/push', device(id))
  await mail()
  return { c, id }
}

test('devices connect once, move between accounts and are dropped when dead', async () => {
  const { c } = await user(), other = await user()
  assert.equal((await c('GET', '/push')).body.key, 'key')
  await c('POST', '/push', device('d1')); await c('POST', '/push', device('d1'))
  assert.deepEqual((await mail()).map((m) => [m.to, m.tag]), [['d1', 'welcome']])
  for (const bad of [{ endpoint: 'https://127.0.0.1/x' }, { endpoint: 'http://fcm.googleapis.com/x' }, { endpoint: 'https://fcm.googleapis.com.evil.test/x' }, { endpoint: 'https://fcm.googleapis.com:8080/x' }, { tz: 'Mars/Base' }]) assert.equal((await c('POST', '/push', device('d2', bad))).status, 400, JSON.stringify(bad))
  for (const ok of ['https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/x', 'https://wns2-par02p.notify.windows.com/w/?t=1']) assert.equal(isPushService(ok), true, ok)
  await other.c('POST', '/push', device('d1'))
  const owner = async () => (await pg.query("select count(*)::int n from push_subs where endpoint like '%/d1'")).rows[0].n
  assert.equal(await owner(), 1)
  await c('DELETE', '/push', { endpoint: device('d1').endpoint }) // no longer theirs
  assert.equal(await owner(), 1)
  await mail()
  gone = device('d1').endpoint
  const from = await user(); await from.c('PATCH', '/me', { username: 'from_x' }); await other.c('PATCH', '/me', { username: 'dead_x' })
  await from.c('PUT', '/rivals/dead_x'); await mail(); gone = null
  assert.equal(await owner(), 0)
})

test('the server keeps one key pair', async () => {
  const a = await pushKeys(db)
  assert.ok(a.publicKey.length > 80 && a.privateKey.length > 40)
  assert.deepEqual(await pushKeys(db), a)
})

test('requests and answers notify the other side, unless switched off', async () => {
  const a = await named('push_a'), b = await named('push_b')
  await a.c('PUT', '/rivals/push_b'); await a.c('PUT', '/rivals/push_b')
  let m = await mail()
  assert.deepEqual(m.map((x) => [x.to, x.tag, x.url]), [['push_b', 'rival', '/compete']])
  assert.match(m[0].body, /طلب تنافس من push_a/)
  // Taking it back and asking again does not ring twice.
  await a.c('DELETE', '/rivals/push_b'); await a.c('PUT', '/rivals/push_b')
  assert.deepEqual(await mail(), [])
  await b.c('PUT', '/rivals/push_a')
  m = await mail()
  assert.deepEqual([m.length, m[0].to, m[0].title], [1, 'push_a', 'بدأ التنافس!'])
  const c = await named('push_c')
  assert.deepEqual((await c.c('PATCH', '/me', { notifyOff: ['rival'] })).body.user.notifyOff, ['rival'])
  await a.c('PUT', '/rivals/push_c')
  assert.deepEqual(await mail(), [])
  assert.equal((await c.c('PATCH', '/me', { notifyOff: ['nope'] })).status, 400)
  assert.equal((await c.c('PATCH', '/me', { remindHour: 24 })).status, 400)
  // Through a link, its owner hears about it.
  const { token } = (await c.c('POST', '/invites')).body
  await c.c('PATCH', '/me', { notifyOff: [] })
  await b.c('POST', `/invites/${token}/accept`)
  assert.deepEqual((await mail()).map((x) => [x.to, x.title]), [['push_c', 'بدأ التنافس!']])
})

test('losing the lead notifies once, and only when it really changes hands', async () => {
  const a = await named('lead_a'), b = await named('lead_b')
  await a.c('PUT', '/rivals/lead_b'); await b.c('PUT', '/rivals/lead_a'); await mail()
  const work = async (who, to) => { // one more review of `to` - 1 pages: that many points
    const { tasks } = (await who.c('POST', '/tasks', { kind: 'review', surah: 2, from: 2, to, ...on(0) })).body
    const id = tasks.find((t) => t.to === to).id
    return (done) => who.c('PUT', `/tasks/${id}/done`, { done })
  }
  await (await work(a, 6))(true) // 5-0: nothing to lose yet
  assert.deepEqual(await mail(), [])
  await (await work(b, 5))(true) // 5-4
  await (await work(b, 2))(true) // 5-5
  assert.deepEqual(await mail(), [])
  const last = await work(b, 3)
  await last(true) // 5-7
  const m = await mail()
  assert.deepEqual(m.map((x) => [x.to, x.tag]), [['lead_a', 'lead']])
  assert.match(m[0].body, /lead_b: 7 مقابل 5/)
  await last(false); await last(true)
  assert.deepEqual(await mail(), [])
  await (await work(b, 10))(true) // already ahead
  assert.deepEqual(await mail(), [])
})

test('reminders go out at the chosen hour of the user, once', async () => {
  await pg.query('delete from push_subs')
  const a = await named('hour_a'), idle = await named('hour_b')
  const at = (utc) => app.notifier.tick(new Date(utc))
  // Monday 4 January 2027, 21:00 in Riyadh. Day 2 of a week that began on the 2nd.
  const add = async (surah, page, day) => (await a.c('POST', '/tasks', { kind: 'hifz', surah, from: page, to: page, ...on(day) })).body.tasks.find((t) => t.surah === surah).id
  await a.c('PATCH', '/me', { remindHour: 21 })
  const done = await add(1, 1, 2); await add(67, 562, 2); await add(78, 582, 3)
  await pg.query(`insert into task_done values ($1, '2027-01-02', '2027-01-04')`, [done])
  await a.c('PUT', '/progress', { surahs: [112, 113, 114], status: 'memorized' })
  const held = (surah, day) => pg.query('update progress set held_at = $2 where surah = $1 and user_id = (select id from users where username = $3)', [surah, day, 'hour_a'])
  await held(112, '2026-12-21'); await held(113, '2026-12-20'); await held(114, '2026-12-30') // 14, 15 and 5 days
  await at('2027-01-04T17:30:00Z')
  assert.deepEqual(await mail(), [])
  await at('2027-01-04T18:00:00Z'); await at('2027-01-04T19:00:00Z')
  const m = await mail()
  assert.deepEqual(m.map((x) => [x.to, x.tag]), [['hour_a', 'ward'], ['hour_a', 'review']])
  assert.equal(m[0].title, 'بقي لك 1 من 2 في ورد اليوم')
  assert.match(m[0].body, /^حفظ سورة الملك$/)
  assert.match(m[1].body, /^سورة الإخلاص:/)
  // A server that wakes up long after stays quiet.
  await a.c('PATCH', '/me', { remindHour: 10 })
  await at('2027-01-05T18:00:00Z')
  assert.deepEqual(await mail(), [])
  assert.ok(idle)
})

test('the weekly result is announced on Saturday morning', async () => {
  await pg.query('delete from push_subs')
  const a = await named('sat_a'), b = await named('sat_b')
  await a.c('PUT', '/rivals/sat_b'); await b.c('PUT', '/rivals/sat_a'); await mail()
  await pg.query("update rivals set created_at = '2026-12-01'")
  await pg.query("update users set remind_hour = 23 where username like 'sat__'")
  const task = async (who, to) => (await who.c('POST', '/tasks', { kind: 'hifz', surah: 2, from: 2, to, ...on(0) })).body.tasks[0].id
  for (const id of [await task(a, 4), await task(b, 3)]) await pg.query("insert into task_done values ($1, '2026-12-26', '2026-12-26')", [id])
  await app.notifier.tick(new Date('2027-01-02T05:00:00Z')); await app.notifier.tick(new Date('2027-01-03T06:00:00Z'))
  assert.deepEqual(await mail(), [])
  await app.notifier.tick(new Date('2027-01-02T06:00:00Z')); await app.notifier.tick(new Date('2027-01-02T07:00:00Z'))
  const m = await mail()
  assert.deepEqual(Object.fromEntries(m.map((x) => [x.to, x.body])), { sat_a: 'فزت على sat_b: 12 مقابل 8', sat_b: 'الفوز من نصيب sat_a: 12 مقابل 8' })
  assert.equal(m.length, 2)
})

test('history shows finished, missed and deleted tasks by day', async () => {
  const { c } = await user(), other = await user()
  const shift = (n) => new Date(Date.parse(weekOf(today)) + n * 864e5).toISOString().slice(0, 10)
  const add = async (surah, page, day) => (await c('POST', '/tasks', { kind: 'hifz', surah, from: page, to: page, ...on(day) })).body.tasks.find((t) => t.surah === surah).id
  const done = await add(1, 1, 0), gone = await add(78, 582, 2), late = await add(67, 562, 3)
  // Created two weeks ago; the week before last: one finished, one finished then deleted, one missed.
  await pg.query('update tasks set created_day = $2 where id = any($1)', [[done, gone, late], shift(-14)])
  await pg.query('insert into task_done (task_id, week, day) values ($1, $3, $4), ($2, $3, $5)', [done, gone, shift(-14), shift(-14), shift(-11)])
  await pg.query('update tasks set deleted_at = $2::date, deleted_day = $2 where id = $1', [gone, shift(-10)])
  await c('POST', '/progress/2/review'); await c('POST', '/progress/2/review')
  const get = async (who, from, to) => (await who('GET', `/history?from=${from}&to=${to}`))
  const { items } = (await get(c, shift(-14), shift(-8))).body
  assert.deepEqual(items.map((i) => [i.day, i.type, i.surah]), [[shift(-14), 'task', 1], [shift(-11), 'task', 78], [shift(-11), 'missed', 67]])
  // The deleted task is not reported as missed later on.
  assert.deepEqual((await get(c, shift(-7), shift(-1))).body.items.map((i) => [i.type, i.surah]), [['missed', 1], ['missed', 67]])
  const now = (await get(c, today, today)).body.items
  assert.deepEqual(now.filter((i) => i.type === 'review'), [{ day: today, type: 'review', surah: 2, times: 1 }])
  assert.equal(now.some((i) => i.type === 'missed'), false)
  assert.deepEqual((await get(other.c, shift(-14), today)).body.items, [])
  assert.equal((await get(c, today, shift(-14))).status, 400)
  assert.equal((await get(c, '2020-01-01', '2026-01-01')).status, 400)
})

/** Signs in to the dashboard and returns a caller. */
async function admin(password = 'open sesame 1', on = app, remoteAddress = '10.1.1.1') {
  const r = await on.inject({ method: 'POST', url: '/api/admin/login', payload: { password }, remoteAddress })
  const cookie = r.cookies.find((c) => c.name === 'rafeeq_admin')
  const c = async (method, url, payload) => { const x = await on.inject({ method, url: '/api/admin' + url, payload, headers: { cookie: cookie ? `rafeeq_admin=${cookie.value}` : '' } }); return { status: x.statusCode, body: x.json(), text: x.body } }
  return { status: r.statusCode, body: r.json(), cookie, c }
}

test('the dashboard opens with its password only', async () => {
  const u = await user(), signedIn = await viaGoogle({ sub: 'nosy', email: 'nosy@example.com' })
  for (const url of ['/overview', '/feedback', '/errors', '/users']) {
    assert.equal((await app.inject({ url: '/api/admin' + url })).statusCode, 401, url)
    assert.equal((await signedIn.c('GET', '/admin' + url)).status, 401, `${url} for a user`)
  }
  for (const [method, url, payload] of [['PUT', '/feedback/1', { done: true }], ['PUT', '/errors/0123456789abcdef', { fixed: true }]]) assert.equal((await u.c(method, '/admin' + url, payload)).status, 401)
  const wrong = await admin('open sesame 2', app, '10.1.1.2')
  assert.deepEqual([wrong.status, wrong.cookie], [401, undefined])
  const a = await admin()
  assert.deepEqual([a.status, a.cookie.httpOnly, a.cookie.sameSite, a.cookie.path], [200, true, 'Strict', '/api/admin'])
  assert.equal((await a.c('GET', '/overview')).status, 200)
  // The admin's session is not a user's.
  assert.equal((await app.inject({ url: '/api/state', headers: { cookie: `rafeeq_session=${a.cookie.value}` } })).statusCode, 401)
  await a.c('POST', '/logout')
  assert.equal((await a.c('GET', '/overview')).status, 401)
  // Guessing stops after a few tries, even with the right one at the end.
  const tries = []
  for (let i = 0; i < 8; i++) tries.push((await admin(i < 7 ? `guess ${i}` : 'open sesame 1', app, '10.1.1.3')).status)
  assert.deepEqual(tries, [401, 401, 401, 401, 401, 401, 429, 429])
})

test('changing the admin password ends open sessions, and without one the dashboard is closed', async () => {
  const a = await admin('open sesame 1', app, '10.1.1.4')
  for (const adminPassword of ['another one 1', '', undefined]) {
    const other = await buildApp({ db, secureCookie: false, google, adminPassword })
    assert.equal((await other.inject({ url: '/api/admin/overview', headers: { cookie: `rafeeq_admin=${a.cookie.value}` } })).statusCode, 401)
    if (!adminPassword) for (const guess of ['undefined', ' ', 'open sesame 1']) assert.equal((await admin(guess, other)).status, 503)
    await other.close()
  }
})

test('complaints and ideas reach the dashboard', async () => {
  const { c } = await user(), a = await admin('open sesame 1', app, '10.1.1.5')
  await c('PATCH', '/me', { username: 'writer_1', name: 'كاتب' })
  assert.equal((await c('POST', '/feedback', { kind: 'complaint', body: '  الزر لا يعمل  ', screen: '393x852 touch' }, { 'user-agent': 'Mozilla/5.0 (iPhone) Safari/604.1' })).status, 200)
  assert.equal((await c('POST', '/feedback', { kind: 'complaint', body: '   ', screen: '1x1' })).status, 400)
  assert.equal((await c('POST', '/feedback', { kind: 'other', body: 'x', screen: '1x1' })).status, 400)
  assert.equal((await app.inject({ method: 'POST', url: '/api/feedback', payload: { kind: 'idea', body: 'x', screen: '1x1' } })).statusCode, 401)
  const { items: [m] } = (await a.c('GET', '/feedback')).body
  assert.deepEqual([m.kind, m.body, m.name, m.username, m.device, m.done], ['complaint', 'الزر لا يعمل', 'كاتب', 'writer_1', 'آيفون · Safari · 393x852', false])
  assert.equal((await a.c('GET', '/overview')).body.feedback, 1)
  assert.equal((await a.c('PUT', `/feedback/${m.id}`, { done: true })).body.items[0].done, true)
  assert.equal((await a.c('GET', '/overview')).body.feedback, 0)
})

test('errors are logged with who, where and on what, and come back if they return', async () => {
  const { c } = await user(), a = await admin('open sesame 1', app, '10.1.1.6')
  await c('PATCH', '/me', { username: 'unlucky' })
  const send = (path, message = 'x is not a function') => c('POST', '/errors', { message, stack: 'TypeError: x\n at f (http://localhost:5173/src/app.tsx:3:4)', path, screen: '820x1180 touch' }, { 'user-agent': 'Mozilla/5.0 (Macintosh) Safari/605' })
  const list = async () => { await app.settled(); return (await a.c('GET', '/errors')).body.items.filter((x) => x.source === 'app') }
  await send('/read/50?x=1'); await app.settled(); await send('/read/312')
  const [e, ...more] = await list()
  assert.equal(more.length, 0)
  // The page someone was reading is not kept.
  assert.deepEqual([e.source, e.place, e.message, e.times, e.users, e.fixed], ['app', '/read/…', 'x is not a function', 2, 1, false])
  assert.deepEqual([e.people[0].username, e.people[0].device], ['unlucky', 'آيباد · Safari · 820x1180'])
  assert.match(e.detail, /at f \(src\/app\.tsx:3:4\)/)
  assert.equal((await a.c('PUT', `/errors/${e.key}`, { fixed: true })).body.items.find((x) => x.key === e.key).fixed, true)
  await send('/read/7')
  const [again] = await list()
  assert.deepEqual([again.key, again.fixed, again.times], [e.key, false, 3])
  // Before signing in, and an invite's token is not kept.
  await app.inject({ method: 'POST', url: '/api/errors', payload: { message: 'blank', stack: '', path: '/invite/AbCdEfGhIjKlMnOpQrStUvWxYzAbCdEfGhIjKlMnOpQ', screen: '1x1' } })
  const blank = (await list()).find((x) => x.message === 'blank')
  assert.deepEqual([blank.place, blank.users, blank.people[0].name], ['/invite/…', 0, null])
})

test('a server failure is logged with its route, and refused requests are not', async (t) => {
  const { c } = await user(), a = await admin('open sesame 1', app, '10.1.1.7'), before = (await a.c('GET', '/errors')).body.items.length
  await c('PATCH', '/me', { username: 'hit_500' })
  assert.equal((await c('POST', '/tasks', { nonsense: 1 })).status, 400)
  assert.equal((await c('DELETE', '/bookmarks/5')).status, 404)
  const real = db.query
  t.mock.method(console, 'error', () => {})
  db.query = (s, p) => s.includes('insert into bookmarks') ? Promise.reject(new Error('disk is full')) : real(s, p)
  const r = await c('PUT', '/bookmarks/77', { on: true })
  db.query = real
  assert.deepEqual([r.status, r.body.error], [500, 'حدث خطأ في الخادم، حاول مرة أخرى'])
  await app.settled()
  const { items } = (await a.c('GET', '/errors')).body, e = items.find((x) => x.message === 'disk is full')
  assert.equal(items.length, before + 1)
  assert.deepEqual([e.source, e.place, e.status, e.people[0].username], ['server', 'PUT /api/bookmarks/:page', 500, 'hit_500'])
})

test('the dashboard counts people and never shows what they memorized or their contacts', async () => {
  const p = await viaGoogle({ sub: 'private1', email: 'secret.mail@example.com' }), { c } = p, a = await admin('open sesame 1', app, '10.1.1.8')
  await c('PATCH', '/me', { username: 'private_1', name: 'صاحب خصوصية', phone: '0555123987', lastPage: 431 })
  await c('PATCH', '/progress/36', { note: 'ملاحظة سرية' })
  await c('PUT', '/progress', { surahs: [36], status: 'memorized' })
  const was = (await a.c('GET', '/overview')).body
  await c('GET', '/state'); await c('GET', '/state'); await app.settled()
  const now = (await a.c('GET', '/overview')).body
  assert.equal(now.active.week, was.active.week + 1) // not today's: the dashboard's day may already be tomorrow here
  assert.equal(now.users.total, (await pg.query('select count(*)::int n from users')).rows[0].n)
  assert.deepEqual([now.days.length, now.days.reduce((n, d) => n + d.joined, 0)], [30, now.users.month])
  const users = await a.c('GET', '/users?q=@PRIVATE_1')
  assert.deepEqual([users.body.total, users.body.items], [1, [{ name: 'صاحب خصوصية', username: 'private_1', joined: users.body.items[0].joined, seen: today, errors: 0 }]])
  assert.match(users.body.items[0].joined, /^\d{4}-\d\d-\d\d$/)
  const all = (await Promise.all(['/overview', '/feedback', '/errors', '/users'].map((u) => a.c('GET', u)))).map((r) => r.text).join('')
  for (const s of ['secret.mail', '0555123987', 'ملاحظة سرية', '431', 'surah', 'memorized', 'google_sub', 'private1"']) assert.equal(all.includes(s), false, s)
})

test('turning mushaf pages is never rate limited, the API is', async () => {
  const codes = async (url, n) => new Set((await Promise.all(Array.from({ length: n }, () => app.inject({ url, remoteAddress: '10.9.9.9' })))).map((r) => r.statusCode))
  assert.equal((await codes('/quran/nope.json', 650)).has(429), false)
  assert.equal((await codes('/api/nope-state', 650)).has(429) || (await codes('/api/state', 650)).has(429), true)
})

test('serves the built site', { skip: !fs.existsSync(new URL('../web/dist/index.html', import.meta.url)) && 'run npm run build first' }, async () => {
  for (const [url, status, cache] of [['/', 200, 'no-cache'], ['/read/50', 200, 'no-cache'], ['/quran/604.json', 200, 'public, max-age=604800'], ['/nope.js', 404], ['/api/nope', 404], ['/../package.json', 404], ['/admin/errors', 200, 'no-cache'], ...fs.readdirSync(new URL('../web/dist/assets', import.meta.url)).filter((f) => f.endsWith('.map')).slice(0, 1).map((f) => [`/assets/${f}`, 404])]) {
    const r = await app.inject({ url })
    assert.equal(r.statusCode, status, url)
    if (cache) assert.equal(r.headers['cache-control'], cache, url)
  }
})
