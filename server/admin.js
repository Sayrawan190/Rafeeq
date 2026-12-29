import { createHash, timingSafeEqual } from 'node:crypto'
import { body, fail, hashToken, newToken, params, str } from './util.js'

const COOKIE = 'rafeeq_admin'
const HOURS = 12
const LIST = 200
/** Days on the dashboard turn over at midnight here. */
const TZ = 'Asia/Riyadh'
const day = (at) => `(${at} at time zone '${TZ}')::date`
const digest = (s) => createHash('sha256').update(s).digest()

// Only counts. Nothing here, or anywhere under /api/admin, says what or how much one person has memorized, read or noted.
const OVERVIEW = `with t as (select ${day('now()')} as today),
  days as (select d::date as day from t, generate_series(t.today - 29, t.today, interval '1 day') d)
select json_build_object(
  'users', (select json_build_object('total', count(*), 'today', count(*) filter (where ${day('created_at')} = t.today), 'week', count(*) filter (where ${day('created_at')} > t.today - 7), 'month', count(*) filter (where ${day('created_at')} > t.today - 30)) from users, t),
  'active', (select json_build_object('today', count(distinct user_id) filter (where day >= t.today), 'week', count(distinct user_id) filter (where day > t.today - 7), 'month', count(distinct user_id) filter (where day > t.today - 30)) from visits, t),
  'uses', json_build_object(
    'onboarded', (select count(*) from users where onboarded),
    'tasks', (select count(distinct user_id) from tasks),
    'notify', (select count(distinct user_id) from push_subs),
    'rivals', (select count(distinct a.user_id) from rivals a join rivals b on b.user_id = a.rival_id and b.rival_id = a.user_id)),
  'feedback', (select count(*) from feedback where done_at is null),
  'errors', (select count(distinct key) from errors where fixed_at is null),
  'days', (select json_agg(json_build_object('day', d.day,
      'joined', (select count(*) from users where ${day('created_at')} = d.day),
      'active', (select count(*) from visits v where v.day = d.day),
      'done', (select count(*) from task_done k where k.day = d.day)) order by d.day) from days d),
  'size', pg_database_size(current_database())
) as x`

const FEEDBACK = `select f.id, f.kind, f.body, f.device, f.created_at as at, f.done_at is not null as done, u.name, u.username
  from feedback f join users u on u.id = f.user_id order by f.done_at is not null, f.created_at desc limit ${LIST}`

const ERRORS = `select e.key, max(e.source) as source, max(e.place) as place, max(e.status) as status, sum(e.times)::int as times, min(e.created_at) as first, max(e.last_at) as last,
    bool_and(e.fixed_at is not null) as fixed, (array_agg(e.message order by e.id desc))[1] as message, (array_agg(e.detail order by e.id desc))[1] as detail,
    json_agg(json_build_object('name', u.name, 'username', u.username, 'device', e.device, 'at', e.last_at, 'times', e.times) order by e.last_at desc) as people
  from errors e left join users u on u.id = e.user_id group by e.key order by bool_and(e.fixed_at is not null), max(e.last_at) desc limit ${LIST}`

const USERS = `select u.name, u.username, ${day('u.created_at')}::text as joined, (select max(day)::text from visits where user_id = u.id) as seen,
    (select count(distinct key)::int from errors where user_id = u.id and fixed_at is null) as errors, count(*) over ()::int as total
  from users u where $1 = '' or position(lower($1) in lower(u.name)) > 0 or position(lower($1) in coalesce(u.username, '')) > 0 order by u.created_at desc limit ${LIST}`

/** The owner's dashboard. It has its own password and session, apart from the users'. */
export async function adminRoutes(app, { db, password, cookieOpts, limit }) {
  const cookie = { ...cookieOpts, path: '/api/admin', sameSite: 'strict' }
  // The password is part of the hash, so changing it ends every open session.
  const hash = (token) => hashToken(`${token}.${password}`)

  app.post('/login', { schema: body({ password: str(1, 200) }), config: { rateLimit: { max: limit, timeWindow: '15 minutes', errorResponseBuilder: () => fail(429, 'محاولات كثيرة، انتظر ربع ساعة ثم حاول') } } }, async (req, reply) => {
    if (!password) throw fail(503, 'لم تُضبط كلمة السر بعد. أضف ADMIN_PASSWORD إلى ملف .env ثم أعد تشغيل السيرفر')
    if (!timingSafeEqual(digest(req.body.password), digest(password))) throw fail(401, 'كلمة السر غير صحيحة')
    const token = newToken()
    await db.query('delete from admin_sessions where expires_at < now()')
    await db.query('insert into admin_sessions (token_hash, expires_at) values ($1, now() + make_interval(hours => $2))', [hash(token), HOURS])
    reply.setCookie(COOKIE, token, { ...cookie, maxAge: HOURS * 3600 })
    return { ok: true }
  })
  app.post('/logout', async (req, reply) => {
    if (req.cookies[COOKIE]) await db.query('delete from admin_sessions where token_hash = $1', [hash(req.cookies[COOKIE])])
    reply.clearCookie(COOKIE, cookie)
    return { ok: true }
  })

  await app.register(async (admin) => {
    admin.addHook('preHandler', async (req) => {
      const token = req.cookies[COOKIE]
      const { rows } = password && token ? await db.query('select 1 from admin_sessions where token_hash = $1 and expires_at > now()', [hash(token)]) : { rows: [] }
      if (!rows.length) throw fail(401, 'اكتب كلمة السر أولاً')
    })
    const feedback = async () => ({ items: (await db.query(FEEDBACK)).rows })
    const errors = async () => ({ items: (await db.query(ERRORS)).rows.map((e) => ({ ...e, users: new Set(e.people.map((p) => p.username ?? p.name).filter(Boolean)).size, people: e.people.slice(0, 20) })) })

    admin.get('/overview', async () => {
      const start = performance.now()
      await db.query('select 1')
      const ping = performance.now() - start
      const { rows: [{ x }] } = await db.query(OVERVIEW)
      return { ...x, ping: Math.round(ping), uptime: Math.round(process.uptime()), memory: process.memoryUsage().rss }
    })
    admin.get('/feedback', feedback)
    admin.put('/feedback/:id', { schema: { ...params({ id: { type: 'integer', minimum: 1 } }), ...body({ done: { type: 'boolean' } }) } }, async (req) => {
      await db.query('update feedback set done_at = case when $2 then now() end where id = $1', [req.params.id, req.body.done])
      return feedback()
    })
    admin.get('/errors', errors)
    // Marked as fixed, it comes back by itself if it happens again.
    admin.put('/errors/:key', { schema: { ...params({ key: { type: 'string', pattern: '^[0-9a-f]{16}$' } }), ...body({ fixed: { type: 'boolean' } }) } }, async (req) => {
      await db.query('update errors set fixed_at = case when $2 then now() end where key = $1', [req.params.key, req.body.fixed])
      return errors()
    })
    admin.get('/users', { schema: { querystring: { type: 'object', properties: { q: str(0, 80) } } } }, async (req) => {
      const { rows } = await db.query(USERS, [(req.query.q ?? '').trim().replace(/^@/, '')])
      return { total: rows[0]?.total ?? 0, items: rows.map(({ total, ...u }) => u) }
    })
  })
}
