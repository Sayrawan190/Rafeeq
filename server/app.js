import fs from 'node:fs'
import path from 'node:path'
import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import compress from '@fastify/compress'
import rateLimit from '@fastify/rate-limit'
import statics from '@fastify/static'
import { adminRoutes } from './admin.js'
import { COUNTS, PAIRS, POINTS, weekOf } from './duel.js'
import { cleanPlace, createErrorLog, describeDevice } from './errors.js'
import { DUE } from './tasks.js'
import { createNotifier, isPushService, isTimeZone, TYPES } from './notify.js'
import { background, body, fail, hashToken, int, isDate, newToken, params, str, TZ } from './util.js'

const SURAHS = JSON.parse(fs.readFileSync(new URL('../shared/surahs.json', import.meta.url), 'utf8'))
const AYAT = JSON.parse(fs.readFileSync(new URL('../shared/ayat.json', import.meta.url), 'utf8'))
const DIST = path.resolve(import.meta.dirname, '../web/dist')
const SESSION_DAYS = 60
const COOKIE = 'rafeeq_session'
const GOOGLE_COOKIE = 'rafeeq_google'
const MAX_RIVALS = 20
const INVITE_DAYS = 7
const MAX_DEVICES = 10

/** Marking a surah again within this many days brings back the dates it had. */
const KEEP_DATES = 7

const uuid = { type: 'string', pattern: '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' }
const username = { type: 'string', pattern: '^[A-Za-z0-9_]{3,20}$' }
const status = { enum: ['none', 'learning', 'memorized', 'mastered'] }
/** Width and height of the window, and whether it is used by touch. */
const screen = { type: 'string', pattern: '^[0-9]{1,5}x[0-9]{1,5}( touch)?$' }

const STATE = `select json_build_object(
  'user', (select json_build_object('id', id, 'name', name, 'username', username, 'onboarded', onboarded, 'email', email, 'phone', phone, 'theme', theme, 'goal', weekly_goal, 'lastPage', last_page, 'notifyOff', notify_off, 'remindHour', remind_hour) from users where id = $1),
  'progress', (select coalesce(json_agg(json_build_object('surah', s, 'status', coalesce(p.status, 'none'), 'heldAt', p.held_at, 'before', coalesce(p.held_before, false), 'from', p.from_ayah, 'to', p.to_ayah, 'masteredAt', p.mastered_at,
      'note', coalesce(p.note, ''), 'lastReview', r.last, 'reviews', coalesce(r.n, 0), 'marked', coalesce(r.marked, false))), '[]')
    from generate_series(1, 114) s
    left join progress p on p.user_id = $1 and p.surah = s
    left join (select surah, max(day) last, count(*)::int n, bool_or(day = $3::date and task_id is null) marked from reviews where user_id = $1 group by surah) r on r.surah = s
    where p.surah is not null or r.surah is not null),
  'tasks', (select coalesce(json_agg(json_build_object('id', t.id, 'kind', t.kind, 'surah', t.surah, 'from', t.from_page, 'to', t.to_page, 'day', t.day,
      'date', $2::date + t.day, 'repeats', t.repeats, 'done', d.task_id is not null) order by t.day, t.created_at), '[]')
    from tasks t left join task_done d on d.task_id = t.id and d.week = $2 where t.user_id = $1 and t.deleted_at is null and ${DUE('$2::date + t.day')}),
  'activity', (select coalesce(json_agg(day order by day), '[]') from (
      select day from reviews where user_id = $1
      union select d.day from task_done d join tasks t on t.id = d.task_id where t.user_id = $1) a),
  'bookmarks', (select coalesce(json_agg(page order by page), '[]') from bookmarks where user_id = $1),
  'requests', (select count(*) from rivals r where r.rival_id = $1 and not exists (select 1 from rivals m where m.user_id = $1 and m.rival_id = r.user_id))
) as state`

// What two people see of each other: the user, then the rivals who agreed. Never the email, phone or notes.
// `weeks` holds both sides' points per week, counted from the day the second one agreed.
const STANDINGS = `select u.username, u.name, u.last_page as "lastPage",
  (select coalesce(json_agg(json_build_object('surah', surah, 'status', status, 'from', from_ayah, 'to', to_ayah)), '[]') from progress where user_id = u.id and (status in ('memorized', 'mastered') or to_ayah is not null)) as held,
  (select json_build_object('done', count(d.task_id), 'total', count(*)) from tasks t left join task_done d on d.task_id = t.id and d.week = $2
    where t.user_id = u.id and t.deleted_at is null and t.day = $3::date - $2::date and ${DUE('$3::date')}) as ward,
  (select json_build_object('today', coalesce(sum(t.to_page - t.from_page + 1) filter (where d.day = $3), 0), 'week', coalesce(sum(t.to_page - t.from_page + 1), 0))
    from task_done d join tasks t on t.id = d.task_id where t.user_id = u.id and d.week = $2) as pages,
  (select count(distinct surah)::int from reviews where user_id = u.id and day = $3) as "reviewedToday",
  (select coalesce(json_agg(day), '[]') from (
      select day from reviews where user_id = u.id
      union select d.day from task_done d join tasks t on t.id = d.task_id where t.user_id = u.id) a) as activity,
  (select coalesce(json_agg(w), '[]') from (
      select d.week, coalesce(sum(p.points) filter (where t.user_id = $1), 0) as mine, coalesce(sum(p.points) filter (where t.user_id = u.id), 0) as theirs
      from tasks t join task_done d on d.task_id = t.id
        cross join lateral (select ${POINTS} as points) p
      where r.rival_id is not null and t.user_id in ($1, u.id) and ${COUNTS}
      group by d.week) w) as weeks
  from users u left join ${PAIRS} r on r.rival_id = u.id
  where u.id = $1 or r.rival_id is not null order by u.id <> $1, r.since desc`

// People who asked and are not answered yet. Someone asked is shown by username only, until they agree.
const REQUESTS = `select
  (select coalesce(json_agg(json_build_object('username', u.username, 'name', u.name) order by r.created_at desc), '[]') from rivals r join users u on u.id = r.user_id
    where r.rival_id = $1 and not exists (select 1 from rivals m where m.user_id = $1 and m.rival_id = r.user_id)) as incoming,
  (select coalesce(json_agg(u.username order by r.created_at desc), '[]') from rivals r join users u on u.id = r.rival_id
    where r.user_id = $1 and not exists (select 1 from rivals m where m.rival_id = $1 and m.user_id = r.rival_id)) as outgoing`

// What a surah's dates were before a change of status, also when it left that status not long ago.
const RECENT = `progress.left_on > $4::date - ${KEEP_DATES}`
const WAS_HELD = `coalesce(progress.held_at, case when ${RECENT} then progress.kept_held end)`
const WAS_BEFORE = `(${WAS_HELD} is not null and coalesce(case when progress.held_at is not null then progress.held_before else progress.kept_before end, false))`
const WAS_MASTERED = `coalesce(progress.mastered_at, case when ${RECENT} then progress.kept_mastered end)`
const SET_STATUS = `insert into progress (user_id, surah, status, held_at, mastered_at)
  select $1, s, $3, case when $3 in ('memorized', 'mastered') then $4::date end, case when $3 = 'mastered' then $4::date end from unnest($2::int[]) s
  on conflict (user_id, surah) do update set status = excluded.status,
    from_ayah = case when excluded.status = 'learning' then progress.from_ayah end, to_ayah = case when excluded.status = 'learning' then progress.to_ayah end,
    held_at = case when excluded.held_at is not null then coalesce(${WAS_HELD}, excluded.held_at) end,
    held_before = excluded.held_at is not null and ${WAS_BEFORE},
    mastered_at = case when excluded.mastered_at is not null then greatest(coalesce(${WAS_MASTERED}, excluded.mastered_at), case when not ${WAS_BEFORE} then coalesce(${WAS_HELD}, excluded.held_at) end) end,
    kept_held = case when excluded.held_at is null then ${WAS_HELD} end,
    kept_before = case when excluded.held_at is null then ${WAS_BEFORE} end,
    kept_mastered = case when excluded.mastered_at is null then ${WAS_MASTERED} end,
    left_on = case when (progress.held_at is not null and excluded.held_at is null) or (progress.mastered_at is not null and excluded.mastered_at is null) then $4::date else progress.left_on end`

const dayBefore = (day) => new Date(Date.parse(day) - 864e5).toISOString().slice(0, 10)
/** The weekly challenge between two people: this week, last week, and who won the finished ones. */
function duel(weeks, today) {
  const now = weekOf(today), before = weekOf(dayBefore(now))
  const score = (week) => { const w = weeks.find((x) => x.week === week); return w ? { mine: w.mine, theirs: w.theirs } : null }
  const past = weeks.filter((w) => w.week < now)
  return { ...(score(now) ?? { mine: 0, theirs: 0 }), last: score(before), wins: past.filter((w) => w.mine > w.theirs).length, losses: past.filter((w) => w.mine < w.theirs).length }
}
const partPages = ({ surah, from, to }) => AYAT.size[surah - 1].slice(from - 1, to).reduce((a, n) => a + n, 0) / 1e4
function standing({ held, activity, weeks, ...rest }, today) {
  const active = new Set(activity)
  let streak = 0
  for (let d = active.has(today) ? today : dayBefore(today); active.has(d); d = dayBefore(d)) streak++
  return { ...rest, streak, surahs: held.filter((h) => !h.to).length, mastered: held.filter((h) => h.status === 'mastered').length, heldPages: held.reduce((a, h) => a + (h.to ? partPages(h) : SURAHS[h.surah - 1].pages), 0) }
}

export async function buildApp({ db, google, appUrl = null, secureCookie = true, trustProxy = false, logger = false, authLimit = 10, adminPassword = '', adminLimit = 8, push = { publicKey: '', send: async () => {} } }) {
  const bg = background()
  const log = createErrorLog({ db, bg, dist: DIST })
  const report = (place, e) => log.add({ source: 'server', place, message: e.message, detail: e.stack, status: e.statusCode ?? null })
  const notifier = createNotifier({ db, send: push.send, report })
  const app = Fastify({ logger, trustProxy, bodyLimit: 64 * 1024 })
  app.decorate('notifier', notifier)
  app.decorate('report', report)
  app.decorate('settled', async () => { await notifier.settled(); await bg.settled() })
  await app.register(cookie)
  await app.register(compress)
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute', allowList: (req) => !req.url.startsWith('/api/'), errorResponseBuilder: () => fail(429, 'محاولات كثيرة، انتظر دقيقة ثم حاول من جديد') })
  const strict = { config: { rateLimit: { max: authLimit, timeWindow: '1 minute' } } }

  app.decorateRequest('userId', null)
  app.decorateRequest('today', '')
  app.addHook('onRequest', async (req, reply) => {
    reply.headers({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' })
    if (!req.url.startsWith('/api/')) return
    reply.header('Cache-Control', 'no-store')
    if (req.method !== 'GET' && req.headers['sec-fetch-site'] === 'cross-site') throw fail(403, 'طلب مرفوض')
    // The browser sends its local date, so a day turns over at the user's midnight.
    const t = req.headers['x-today']
    const now = Date.now()
    req.today = isDate(t) && Math.abs(Date.parse(t) - now) < 2 * 864e5 ? t : new Date(now).toISOString().slice(0, 10)
  })
  app.setErrorHandler((e, req, reply) => {
    if (e.validation) return reply.code(400).send({ error: 'بيانات غير صحيحة' })
    const code = e.statusCode ?? 500
    if (code >= 500 && !e.expose) {
      req.log.error(e)
      if (!logger) console.error(e)
      log.add({ source: 'server', place: `${req.method} ${req.routeOptions.url ?? cleanPlace(req.url)}`, message: e.message, detail: e.stack, status: code, userId: req.userId, device: describeDevice(req.headers['user-agent']) })
    }
    reply.code(code).send({ error: e.expose ? e.message : code < 500 ? 'طلب غير صحيح' : 'حدث خطأ في الخادم، حاول مرة أخرى' })
  })

  const cookieOpts = { path: '/', httpOnly: true, sameSite: 'lax', secure: secureCookie }
  async function startSession(reply, userId) {
    const token = newToken()
    await db.query(`insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(days => $3))`, [hashToken(token), userId, SESSION_DAYS])
    reply.setCookie(COOKIE, token, { ...cookieOpts, maxAge: SESSION_DAYS * 86400 })
  }
  const state = async (userId, today) => (await db.query(STATE, [userId, weekOf(today), today])).rows[0].state
  const signedIn = async (req) => {
    const token = req.cookies[COOKIE]
    return token ? (await db.query('select user_id from sessions where token_hash = $1 and expires_at > now()', [hashToken(token)])).rows[0]?.user_id : undefined
  }
  app.get('/api/health', async () => { await db.query('select 1'); return { ok: true } })

  // Errors from the browser. Open to people who are not signed in, because signing in can fail too.
  app.post('/api/errors', { schema: body({ message: str(1, 500), stack: str(0, 8000), path: str(0, 300), screen }), config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const { message, stack, path, screen } = req.body
    log.add({ source: 'app', message, detail: stack, place: cleanPlace(path), userId: await signedIn(req), device: describeDevice(req.headers['user-agent'], screen) })
    return { ok: true }
  })
  await app.register(adminRoutes, { prefix: '/api/admin', db, password: adminPassword.trim(), cookieOpts: { httpOnly: true, secure: secureCookie }, limit: adminLimit })

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[COOKIE]
    if (token) await db.query('delete from sessions where token_hash = $1', [hashToken(token)])
    reply.clearCookie(COOKIE, cookieOpts)
    return { ok: true }
  })

  const googleCookie = { path: '/api/auth/google', httpOnly: true, sameSite: 'lax', secure: secureCookie }
  const googleRedirect = (req) => `${appUrl ?? `${req.protocol}://${req.host}`}/api/auth/google/callback`

  app.get('/api/auth/google', strict, async (req, reply) => {
    const attempt = { state: newToken(), nonce: newToken(), verifier: newToken() }
    reply.setCookie(GOOGLE_COOKIE, Object.values(attempt).join('.'), { ...googleCookie, maxAge: 600 })
    return reply.redirect(google.url({ ...attempt, redirect: googleRedirect(req) }))
  })

  app.get('/api/auth/google/callback', strict, async (req, reply) => {
    const [expected, nonce, verifier] = (req.cookies[GOOGLE_COOKIE] ?? '').split('.')
    reply.clearCookie(GOOGLE_COOKIE, googleCookie)
    const { code, state: given, error } = req.query
    if (error === 'access_denied') return reply.redirect('/')
    try {
      if (!verifier || given !== expected || typeof code !== 'string') throw new Error('Google sign-in expired or was not started here')
      const who = await google.identity({ code, nonce, verifier, redirect: googleRedirect(req) })
      // The Google id decides who someone is; their email can change, so it is only kept up to date.
      const { rows: [u] } = await db.query(`insert into users (google_sub, email, name) values ($1, $2, $3)
        on conflict (google_sub) do update set email = excluded.email returning id`, [who.sub, who.email, who.name])
      await db.query('delete from sessions where user_id = $1 and expires_at < now()', [u.id])
      await startSession(reply, u.id)
      return reply.redirect('/home')
    } catch (e) {
      console.error('google sign-in failed:', e.message)
      log.add({ source: 'server', place: 'الدخول بحساب Google', message: e.message, detail: e.stack, device: describeDevice(req.headers['user-agent']) })
      return reply.redirect('/?error=google')
    }
  })

  // Everything below needs a session. Each write answers with the fresh state.
  await app.register(async (api) => {
    api.addHook('preHandler', async (req) => {
      const id = await signedIn(req)
      if (!id) throw fail(401, 'سجّل الدخول أولاً')
      req.userId = id
    })
    const fresh = (req) => state(req.userId, req.today)

    // Asked for once each time the app is opened.
    api.get('/state', async (req) => {
      bg.run(() => db.query('insert into visits (user_id, day) values ($1, $2) on conflict do nothing', [req.userId, req.today]))
      return fresh(req)
    })

    api.post('/feedback', { schema: body({ kind: { enum: ['complaint', 'idea'] }, body: str(1, 2000), screen }), config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req) => {
      const { kind, body, screen } = req.body
      if (!body.trim()) throw fail(400, 'اكتب رسالتك أولاً')
      await db.query('insert into feedback (user_id, kind, body, device) values ($1, $2, $3, $4)', [req.userId, kind, body.trim(), describeDevice(req.headers['user-agent'], screen)])
      return { ok: true }
    })

    // What happened on each day of a range: finished and missed tasks, reviews, surahs completed. From today on, also what is planned.
    api.get('/history', { schema: { querystring: { type: 'object', properties: { from: str(10, 10), to: str(10, 10) }, required: ['from', 'to'] } } }, async (req) => {
      const { from, to } = req.query
      if (!isDate(from) || !isDate(to) || from > to || Date.parse(to) - Date.parse(from) > 45 * 864e5) throw fail(400, 'تاريخ غير صحيح')
      const { rows } = await db.query(`select coalesce(json_agg(x.item order by x.day, x.rank, x.surah), '[]') items from (
        select d.day, 1 as rank, t.surah, json_build_object('day', d.day, 'type', 'task', 'surah', t.surah, 'kind', t.kind, 'from', t.from_page, 'to', t.to_page) item
          from task_done d join tasks t on t.id = d.task_id where t.user_id = $1 and d.day between $2::date and $3::date
        union all
        select w.week + t.day, 5, t.surah, json_build_object('day', w.week + t.day, 'type', 'missed', 'surah', t.surah, 'kind', t.kind, 'from', t.from_page, 'to', t.to_page)
          from tasks t cross join (select $4::date + 7 * n as week from generate_series(0, 7) n) w
          where t.user_id = $1 and w.week + t.day between $2::date and $3::date and w.week + t.day < $5::date and ${DUE('w.week + t.day')}
            and w.week + t.day >= coalesce(t.created_day, (t.created_at at time zone '${TZ}')::date) and (t.deleted_at is null or coalesce(t.deleted_day, (t.deleted_at at time zone '${TZ}')::date) > w.week + t.day)
            and not exists (select 1 from task_done d where d.task_id = t.id and d.week = w.week)
        union all
        select w.week + t.day, 0, t.surah, json_build_object('day', w.week + t.day, 'type', 'planned', 'surah', t.surah, 'kind', t.kind, 'from', t.from_page, 'to', t.to_page, 'id', t.id, 'repeats', t.repeats)
          from tasks t cross join (select $4::date + 7 * n as week from generate_series(0, 7) n) w
          where t.user_id = $1 and t.deleted_at is null and w.week + t.day between $2::date and $3::date and w.week + t.day >= $5::date and ${DUE('w.week + t.day')}
            and not exists (select 1 from task_done d where d.task_id = t.id and d.week = w.week)
        union all
        select day, 2, surah, json_build_object('day', day, 'type', 'review', 'surah', surah, 'times', count(*))
          from reviews where user_id = $1 and task_id is null and day between $2::date and $3::date group by day, surah
        union all
        select held_at, 3, surah, json_build_object('day', held_at, 'type', 'held', 'surah', surah) from progress where user_id = $1 and not held_before and held_at between $2::date and $3::date
        union all
        select mastered_at, 4, surah, json_build_object('day', mastered_at, 'type', 'mastered', 'surah', surah) from progress where user_id = $1 and mastered_at between $2::date and $3::date
      ) x`, [req.userId, from, to, weekOf(from), req.today])
      return { items: rows[0].items }
    })

    api.patch('/me', { schema: body({ name: str(1, 80), phone: { type: 'string', pattern: '^(\\+?[0-9]{8,15})?$' }, username, theme: { enum: ['light', 'dark'] }, goal: { type: 'number', minimum: 0.5, maximum: 200 }, lastPage: int(1, 604),
      notifyOff: { type: 'array', items: { enum: TYPES }, uniqueItems: true }, remindHour: int(0, 23) }, []) }, async (req) => {
      const b = req.body
      if (b.name !== undefined && !b.name.trim()) throw fail(400, 'اكتب اسمك')
      await db.query(`update users set name = coalesce($2, name), phone = coalesce($3, phone), theme = coalesce($4, theme),
        weekly_goal = coalesce($5, weekly_goal), last_page = coalesce($6, last_page), username = coalesce($7, username),
        notify_off = coalesce($8, notify_off), remind_hour = coalesce($9, remind_hour) where id = $1`,
      [req.userId, b.name?.trim() ?? null, b.phone ?? null, b.theme ?? null, b.goal ?? null, b.lastPage ?? null, b.username?.toLowerCase() ?? null, b.notifyOff ?? null, b.remindHour ?? null]).catch((e) => {
        throw e.code === '23505' ? fail(409, 'هذا الاسم مأخوذ، جرّب غيره') : e
      })
      return fresh(req)
    })

    const standings = async (req) => {
      const [{ rows }, { rows: [requests] }] = await Promise.all([db.query(STANDINGS, [req.userId, weekOf(req.today), req.today]), db.query(REQUESTS, [req.userId])])
      const [me, ...rivals] = rows
      return { me: standing(me, req.today), rivals: rivals.map((r) => ({ ...standing(r, req.today), duel: duel(r.weeks, req.today) })), ...requests }
    }
    /** Stops anyone without a username, or with a full list, from adding `other`. */
    const checkRoom = async (id, other, full) => {
      const { rows: [u] } = await db.query('select username, (select count(*)::int from rivals where user_id = $1 and rival_id <> $2) as n from users where id = $1', [id, other])
      if (!u.username) throw fail(400, 'اختر اسم المستخدم أولاً')
      if (u.n >= MAX_RIVALS) throw fail(400, full)
    }
    const MY_LIST_FULL = `الحد ${MAX_RIVALS} منافساً، احذف أحدهم أولاً`

    api.get('/rivals', standings)

    // Sends a request, or accepts the one that person already sent.
    // Limited, so nobody can walk through names to find who is registered.
    api.put('/rivals/:username', { schema: params({ username }), config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
      const { rows: [u] } = await db.query('select id from users where username = $1', [req.params.username.toLowerCase()])
      if (!u) throw fail(404, 'لا يوجد أحد بهذا الاسم')
      if (u.id === req.userId) throw fail(400, 'هذا اسمك أنت')
      await checkRoom(req.userId, u.id, MY_LIST_FULL)
      const { rows: added } = await db.query('insert into rivals (user_id, rival_id) values ($1, $2) on conflict do nothing returning 1', [req.userId, u.id])
      if (added.length) notifier.rival(req.userId, u.id, req.today)
      return standings(req)
    })

    // Ends it for both: removes a rival, declines a request or takes one back.
    api.delete('/rivals/:username', { schema: params({ username }) }, async (req) => {
      await db.query(`delete from rivals r using users u where u.username = $2 and ((r.user_id = $1 and r.rival_id = u.id) or (r.user_id = u.id and r.rival_id = $1))`, [req.userId, req.params.username.toLowerCase()])
      return standings(req)
    })

    api.post('/invites', async (req) => {
      const token = newToken()
      await db.query('delete from invites where user_id = $1 and expires_at < now()', [req.userId])
      await db.query('insert into invites (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(days => $3))', [hashToken(token), req.userId, INVITE_DAYS])
      return { token }
    })
    const inviter = async (req) => {
      const { rows: [u] } = await db.query('select u.id, u.name, u.username from invites i join users u on u.id = i.user_id where i.token_hash = $1 and i.expires_at > now()', [hashToken(req.params.token)])
      if (!u) throw fail(404, 'انتهت صلاحية الدعوة، اطلب رابطاً جديداً')
      if (u.id === req.userId) throw fail(400, 'هذا رابطك أنت، أرسله لصاحبك')
      return u
    }
    const byToken = { schema: params({ token: str(43, 43) }) }

    api.get('/invites/:token', byToken, async (req) => {
      const { name, username } = await inviter(req)
      return { name, username }
    })

    // Sharing the link was the owner's consent, so both sides are added.
    api.post('/invites/:token/accept', byToken, async (req) => {
      const u = await inviter(req)
      await checkRoom(req.userId, u.id, MY_LIST_FULL)
      await checkRoom(u.id, req.userId, 'قائمة صاحبك ممتلئة، اطلب منه أن يحذف أحداً')
      const { rows: added } = await db.query('insert into rivals (user_id, rival_id) values ($1, $2), ($2, $1) on conflict do nothing returning 1', [req.userId, u.id])
      if (added.length) notifier.rival(req.userId, u.id, req.today)
      return standings(req)
    })

    api.put('/progress', { schema: body({ surahs: { type: 'array', items: int(1, 114), minItems: 1, maxItems: 114, uniqueItems: true }, status }) }, async (req) => {
      await db.tx(async (c) => {
        await c.query(SET_STATUS, [req.userId, req.body.surahs, req.body.status, req.today])
        // Chosen by hand now, so undoing an old tick no longer changes it.
        await c.query('update task_done d set began = false from tasks t where t.id = d.task_id and d.began and t.user_id = $1 and t.surah = any($2::int[])', [req.userId, req.body.surahs])
      })
      return fresh(req)
    })

    const checkPart = ({ surah, from, to }) => { if (from > to || to > SURAHS[surah - 1].ayat) throw fail(400, `سورة ${SURAHS[surah - 1].name} عدد آياتها ${SURAHS[surah - 1].ayat}`) }
    const isWhole = ({ surah, from, to }) => from === 1 && to === SURAHS[surah - 1].ayat

    // What was memorized before the app: whole surahs and parts of surahs. Sent empty when there is nothing.
    // Surahs already memorized here are left as they are.
    api.post('/setup', { schema: body({ surahs: { type: 'array', items: int(1, 114), maxItems: 114, uniqueItems: true },
      parts: { type: 'array', maxItems: 114, items: { type: 'object', properties: { surah: int(1, 114), from: int(1, 286), to: int(1, 286) }, required: ['surah', 'from', 'to'], additionalProperties: false } } }) }, async (req) => {
      const { surahs, parts } = req.body
      parts.forEach(checkPart)
      const whole = [...surahs, ...parts.filter(isWhole).map((p) => p.surah)], some = parts.filter((p) => !isWhole(p))
      if (new Set([...whole, ...some.map((p) => p.surah)]).size !== whole.length + some.length) throw fail(400, 'بيانات غير صحيحة')
      await db.tx(async (c) => {
        await c.query(`insert into progress (user_id, surah, status, held_at, held_before) select $1, s, 'memorized', $3, true from unnest($2::int[]) s
          on conflict (user_id, surah) do update set status = 'memorized', held_at = excluded.held_at, held_before = true, from_ayah = null, to_ayah = null
          where progress.status not in ('memorized', 'mastered')`, [req.userId, whole, req.today])
        await c.query(`insert into progress (user_id, surah, status, from_ayah, to_ayah) select $1, s, 'learning', a, b from unnest($2::int[], $3::int[], $4::int[]) x(s, a, b)
          on conflict (user_id, surah) do update set status = 'learning', from_ayah = excluded.from_ayah, to_ayah = excluded.to_ayah
          where progress.status not in ('memorized', 'mastered')`, [req.userId, some.map((p) => p.surah), some.map((p) => p.from), some.map((p) => p.to)])
        await c.query('update users set onboarded = true where id = $1', [req.userId])
      })
      return fresh(req)
    })

    // How far a surah in progress has got. Reaching all of it completes the surah today.
    api.put('/progress/:surah/part', { schema: { ...params({ surah: int(1, 114) }), ...body({ from: int(1, 286), to: int(1, 286) }) } }, async (req) => {
      const part = { surah: req.params.surah, ...req.body }
      checkPart(part)
      const mine = "where user_id = $1 and surah = $2 and status = 'learning'"
      if (isWhole(part)) await db.query(`update progress set status = 'memorized', held_at = $3, from_ayah = null, to_ayah = null ${mine}`, [req.userId, part.surah, req.today])
      else await db.query(`update progress set from_ayah = $3, to_ayah = $4 ${mine}`, [req.userId, part.surah, part.from, part.to])
      return fresh(req)
    })

    api.patch('/progress/:surah', { schema: { ...params({ surah: int(1, 114) }), ...body({ heldAt: str(10, 10), masteredAt: str(10, 10), note: str(0, 5000) }, []) } }, async (req) => {
      const { heldAt, masteredAt, note } = req.body
      for (const d of [heldAt, masteredAt]) if (d !== undefined && (!isDate(d) || d > req.today)) throw fail(400, 'تاريخ غير صحيح')
      if (heldAt || masteredAt) {
        const { rows: [p] } = await db.query('select case when not held_before then held_at::text end as held, mastered_at::text as mastered from progress where user_id = $1 and surah = $2', [req.userId, req.params.surah])
        const held = heldAt ?? p?.held, mastered = p?.mastered && (masteredAt ?? p.mastered)
        if (held && mastered && mastered < held) throw fail(400, 'تاريخ التثبيت لا يكون قبل تاريخ الحفظ')
      }
      await db.query(`insert into progress (user_id, surah, note) values ($1, $2, coalesce($5, ''))
        on conflict (user_id, surah) do update set
          held_at = case when progress.held_at is not null then coalesce($3::date, progress.held_at) end,
          held_before = progress.held_before and $3::date is null,
          mastered_at = case when progress.mastered_at is not null then coalesce($4::date, progress.mastered_at) end,
          note = coalesce($5, progress.note)`, [req.userId, req.params.surah, heldAt ?? null, masteredAt ?? null, note ?? null])
      return fresh(req)
    })

    // "Reviewed today", marked on the surah itself: once a day however often it is pressed, and it can be taken back the same day.
    api.post('/progress/:surah/review', { schema: params({ surah: int(1, 114) }) }, async (req) => {
      await db.tx(async (c) => {
        await c.query('select 1 from users where id = $1 for update', [req.userId])
        await c.query('insert into reviews (user_id, surah, day) select $1::uuid, $2::int, $3::date where not exists (select 1 from reviews where user_id = $1 and surah = $2 and day = $3 and task_id is null)', [req.userId, req.params.surah, req.today])
      })
      return fresh(req)
    })
    api.delete('/progress/:surah/review', { schema: params({ surah: int(1, 114) }) }, async (req) => {
      await db.query('delete from reviews where user_id = $1 and surah = $2 and day = $3 and task_id is null', [req.userId, req.params.surah, req.today])
      return fresh(req)
    })

    /** Checks a chosen day: from this week on, up to about a year ahead. */
    const checkDay = (req, date) => { if (!isDate(date) || date < weekOf(req.today) || Date.parse(date) - Date.parse(req.today) > 400 * 864e5) throw fail(400, 'تاريخ غير صحيح') }
    /** Puts a task on a day, unless the same one is already due then. Runs in a transaction, one at a time per user, so two quick taps cannot both pass. */
    const place = async (c, req, { kind, surah, from, to, date, repeats }) => {
      await c.query('select 1 from users where id = $1 for update', [req.userId])
      const week = weekOf(date), later = week > weekOf(req.today)
      const { rows: [t] } = await c.query(`insert into tasks (user_id, kind, surah, from_page, to_page, day, repeats, starts, created_at, created_day)
        select $1::uuid, $2::text, $3::int, $4::int, $5::int, $6::int, $7::boolean, $8::date, clock_timestamp(), $10::date
        where not exists (select 1 from tasks t where t.user_id = $1 and t.kind = $2 and t.surah = $3 and t.from_page = $4 and t.to_page = $5 and t.day = $6 and t.deleted_at is null
          and ((t.repeats and $7) or ${DUE('$9::date')})) returning id`,
      [req.userId, kind, surah, from, to, (Date.parse(date) - Date.parse(week)) / 864e5, repeats, repeats && !later ? null : date, date, req.today])
      if (!t) throw fail(409, 'هذه المهمة موجودة في جدولك لنفس اليوم')
      return t.id
    }

    api.post('/tasks', { schema: body({ kind: { enum: ['hifz', 'tathbit', 'review'] }, surah: int(1, 114), from: int(1, 604), to: int(1, 604), date: str(10, 10), repeats: { type: 'boolean' } }) }, async (req) => {
      const t = req.body
      const s = SURAHS[t.surah - 1]
      if (t.from > t.to || t.from < s.start || t.to > s.end) throw fail(400, `سورة ${s.name} من صفحة ${s.start} إلى صفحة ${s.end}`)
      checkDay(req, t.date)
      await db.tx((c) => place(c, req, t))
      return fresh(req)
    })

    // Moves a task to another day. It is closed and opened again under a new id, so past days keep what was planned on them.
    // This week's tick goes along, as long as the new day is in this week.
    api.put('/tasks/:id/move', { schema: { ...params({ id: uuid }), ...body({ date: str(10, 10) }) } }, async (req) => {
      const { id } = req.params, { date } = req.body, week = weekOf(req.today)
      checkDay(req, date)
      await db.tx(async (c) => {
        const { rows: [t] } = await c.query('update tasks set deleted_at = now(), deleted_day = $3 where id = $1 and user_id = $2 and deleted_at is null returning kind, surah, from_page as "from", to_page as "to", repeats', [id, req.userId, req.today])
        if (!t) throw fail(404, 'المهمة غير موجودة')
        const moved = await place(c, req, { ...t, date })
        if (weekOf(date) !== week) return
        await c.query('update task_done set task_id = $2 where task_id = $1 and week = $3', [id, moved, week])
        await c.query('update reviews set task_id = $2 where task_id = $1 and week = $3', [id, moved, week])
      })
      return fresh(req)
    })

    api.delete('/tasks/:id', { schema: params({ id: uuid }) }, async (req) => {
      // Kept but hidden, so days already worked still count.
      await db.query('update tasks set deleted_at = now(), deleted_day = $3 where id = $1 and user_id = $2 and deleted_at is null', [req.params.id, req.userId, req.today])
      return fresh(req)
    })

    api.put('/tasks/:id/done', { schema: { ...params({ id: uuid }), ...body({ done: { type: 'boolean' } }) } }, async (req) => {
      const week = weekOf(req.today)
      const finished = await db.tx(async (c) => {
        const { rows: [t] } = await c.query(`select id, kind, surah, from_page, to_page, ${DUE('$3::date + t.day')} as due from tasks t where id = $1 and user_id = $2 and deleted_at is null for update`, [req.params.id, req.userId, week])
        if (!t) throw fail(404, 'المهمة غير موجودة')
        if (!req.body.done) {
          const { rows: [gone] } = await c.query('delete from task_done where task_id = $1 and week = $2 returning began', [t.id, week])
          await c.query('delete from reviews where task_id = $1 and week = $2', [t.id, week])
          if (!gone?.began) return
          // The surah goes back to where it was, unless another finished task still speaks for it.
          const { rows: other } = await c.query(`update task_done d set began = true from (select d.task_id, d.week from task_done d join tasks t on t.id = d.task_id where t.user_id = $1 and t.surah = $2 and t.kind = 'hifz' limit 1) x
            where d.task_id = x.task_id and d.week = x.week returning 1`, [req.userId, t.surah])
          if (!other.length) await c.query("update progress set status = 'none' where user_id = $1 and surah = $2 and status = 'learning' and to_ayah is null", [req.userId, t.surah])
          return
        }
        if (!t.due) throw fail(409, 'هذه المهمة ليست من مهام هذا الأسبوع')
        const { rows: added } = await c.query('insert into task_done (task_id, week, day) values ($1, $2, $3) on conflict do nothing returning 1', [t.id, week, req.today])
        if (t.kind === 'hifz') {
          const { rows: began } = await c.query(`insert into progress (user_id, surah, status) values ($1, $2, 'learning')
            on conflict (user_id, surah) do update set status = 'learning' where progress.status = 'none' returning 1`, [req.userId, t.surah])
          if (began.length) await c.query('update task_done set began = true where task_id = $1 and week = $2', [t.id, week])
        } else {
          await c.query('insert into reviews (user_id, surah, day, task_id, week) values ($1, $2, $3, $4, $5) on conflict do nothing', [req.userId, t.surah, req.today, t.id, week])
        }
        return added.length ? t : null
      })
      if (finished) notifier.lead(req.userId, finished, req.today)
      return fresh(req)
    })

    const endpoint = str(1, 1000)
    api.get('/push', async () => ({ key: push.publicKey }))

    // Connects this browser, or moves it to whoever is signed in on it now.
    api.post('/push', { schema: body({ endpoint, p256dh: str(80, 100), auth: str(16, 40), tz: str(1, 60) }) }, async (req) => {
      const { endpoint, p256dh, auth, tz } = req.body
      if (!isPushService(endpoint) || !isTimeZone(tz)) throw fail(400, 'هذا المتصفح لا يدعم الإشعارات')
      const { rows: [had] } = await db.query('select 1 from push_subs where endpoint = $1 and user_id = $2', [endpoint, req.userId])
      await db.query(`insert into push_subs (endpoint, user_id, p256dh, auth) values ($1, $2, $3, $4)
        on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`, [endpoint, req.userId, p256dh, auth])
      await db.query('delete from push_subs where user_id = $1 and endpoint not in (select endpoint from push_subs where user_id = $1 order by created_at desc limit $2)', [req.userId, MAX_DEVICES])
      await db.query('update users set tz = $2 where id = $1', [req.userId, tz])
      if (!had) notifier.welcome({ endpoint, p256dh, auth })
      return { ok: true }
    })

    api.delete('/push', { schema: body({ endpoint }) }, async (req) => {
      await db.query('delete from push_subs where endpoint = $1 and user_id = $2', [req.body.endpoint, req.userId])
      return { ok: true }
    })

    api.put('/bookmarks/:page', { schema: { ...params({ page: int(1, 604) }), ...body({ on: { type: 'boolean' } }) } }, async (req) => {
      await db.query(req.body.on ? 'insert into bookmarks (user_id, page) values ($1, $2) on conflict do nothing' : 'delete from bookmarks where user_id = $1 and page = $2', [req.userId, req.params.page])
      return fresh(req)
    })
  }, { prefix: '/api' })

  if (fs.existsSync(DIST)) {
    await app.register(statics, {
      root: DIST, cacheControl: false,
      // Kept beside the build for errors.js, not for visitors.
      allowedPath: (name) => !name.endsWith('.map'),
      setHeaders: (reply, file) => {
        const f = file.replaceAll('\\', '/')
        reply.header('Cache-Control', f.includes('/assets/') ? 'public, max-age=31536000, immutable' : f.includes('/quran/') ? 'public, max-age=604800' : 'no-cache')
      },
    })
  }
  app.setNotFoundHandler((req, reply) => {
    const isPage = req.method === 'GET' && !req.url.startsWith('/api/') && !path.extname(req.url.split('?')[0])
    if (isPage && fs.existsSync(DIST)) return reply.sendFile('index.html')
    reply.code(404).send({ error: 'غير موجود' })
  })
  return app
}
