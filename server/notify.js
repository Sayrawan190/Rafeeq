import fs from 'node:fs'
import { generateVAPIDKeys, sendNotification } from 'web-push'
import { SCORES, weekOf, WORTH } from './duel.js'
import { DUE } from './tasks.js'

const SURAHS = JSON.parse(fs.readFileSync(new URL('../shared/surahs.json', import.meta.url), 'utf8'))
const KIND = { hifz: 'حفظ', tathbit: 'تثبيت', review: 'مراجعة' }
/** The kinds a user can switch off. */
export const TYPES = ['ward', 'review', 'rival', 'duel', 'lead']
const REVIEW_DAYS = 14
const RESULT_HOUR = 9
/** A reminder missed while the server was down is still sent within this many hours. */
const LATE_HOURS = 2

/** Only the browsers' own push services, so a made-up subscription cannot aim the server at another address. */
export function isPushService(endpoint) {
  try {
    const u = new URL(endpoint)
    return u.protocol === 'https:' && !u.port && !u.username && (u.hostname === 'fcm.googleapis.com' || /\.(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(u.hostname))
  } catch { return false }
}
export function isTimeZone(tz) {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true } catch { return false }
}
function localTime(now, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) }
}

/** The key pair that identifies this server to the push services. Made once and kept in the database. */
export async function pushKeys(db) {
  const read = async () => (await db.query(`select value from settings where key = 'vapid'`)).rows[0]?.value
  const kept = await read()
  if (kept) return kept
  await db.query(`insert into settings (key, value) values ('vapid', $1) on conflict do nothing`, [JSON.stringify(generateVAPIDKeys())])
  return read()
}
export const webPush = (keys, subject) => (sub, message) => sendNotification(sub, JSON.stringify(message), { vapidDetails: { subject, ...keys }, TTL: 12 * 3600, timeout: 10000 })

const join = (names) => names.length <= 3 ? names.join(' و') : `${names.slice(0, 2).join(' و')} و${names.length - 2} غيرها`

export function createNotifier({ db, send, report = () => {} }) {
  const running = new Set()
  /** Runs in the background: a notification never delays or breaks an answer. */
  const later = (work) => {
    const p = work().catch((e) => { console.error('notification failed:', e.message); report('إشعار', e) }).finally(() => running.delete(p))
    running.add(p)
  }

  async function deliver(subs, message) {
    await Promise.all(subs.map(async ({ endpoint, p256dh, auth }) => {
      try { await send({ endpoint, keys: { p256dh, auth } }, message) } catch (e) {
        // The browser dropped this subscription.
        if (e.statusCode === 404 || e.statusCode === 410) await db.query('delete from push_subs where endpoint = $1', [endpoint])
        else { console.error('push refused:', e.statusCode ?? e.message); report('إرسال إشعار', e) }
      }
    }))
  }
  /** Sends once per `key`, unless the user has no device or switched this type off. */
  async function notify(userId, type, key, message) {
    const { rows } = await db.query(`insert into notices (user_id, key) select id, $2 from users where id = $1 and not $3 = any(notify_off) and exists (select 1 from push_subs where user_id = $1)
      on conflict do nothing returning 1`, [userId, key, type])
    if (!rows.length) return
    const { rows: subs } = await db.query('select endpoint, p256dh, auth from push_subs where user_id = $1', [userId])
    await deliver(subs, { ...message, tag: type })
  }

  async function ward(user, day) {
    const week = weekOf(day)
    const { rows } = await db.query(`select t.kind, t.surah, d.task_id is not null as done from tasks t left join task_done d on d.task_id = t.id and d.week = $2
      where t.user_id = $1 and t.deleted_at is null and t.day = $3::date - $2::date and ${DUE('$3::date')} order by t.created_at`, [user, week, day])
    const left = rows.filter((t) => !t.done)
    if (left.length) await notify(user, 'ward', `ward:${day}`, { title: rows.length === left.length ? 'وردك اليوم ينتظرك' : `بقي لك ${left.length} من ${rows.length} في ورد اليوم`, body: join(left.map((t) => `${KIND[t.kind]} سورة ${SURAHS[t.surah - 1].name}`)), url: '/home' })
  }
  async function review(user, day) {
    // On the day a surah falls due, then weekly while it is still waiting.
    const { rows } = await db.query(`select p.surah from progress p left join (select surah, max(day) as last from reviews where user_id = $1 group by surah) r on r.surah = p.surah
      where p.user_id = $1 and p.status in ('memorized', 'mastered') and $2::date - greatest(p.held_at, r.last) >= ${REVIEW_DAYS} and ($2::date - greatest(p.held_at, r.last)) % 7 = 0 order by p.surah`, [user, day])
    if (rows.length) await notify(user, 'review', `review:${day}`, { title: 'حان وقت المراجعة', body: `${join(rows.map((r) => `سورة ${SURAHS[r.surah - 1].name}`))}: مضى أسبوعان أو أكثر دون مراجعة`, url: '/home' })
  }
  async function result(user, day) {
    const { rows } = await db.query(SCORES, [user, new Date(Date.parse(day) - 7 * 864e5).toISOString().slice(0, 10)])
    const played = rows.filter((r) => r.mine || r.theirs)
    if (!played.length) return
    const line = (r) => r.mine === r.theirs ? `تعادل مع ${r.name}: ${r.mine} مقابل ${r.theirs}` : r.mine > r.theirs ? `فزت على ${r.name}: ${r.mine} مقابل ${r.theirs}` : `الفوز من نصيب ${r.name}: ${r.theirs} مقابل ${r.mine}`
    await notify(user, 'duel', `duel:${day}`, { title: 'نتيجة تحدي الأسبوع', body: [...played.slice(0, 3).map(line), ...(played.length > 3 ? [`و${played.length - 3} غيرهم`] : [])].join('\n'), url: '/compete' })
  }

  return {
    /** Tells a new device that it is connected. */
    welcome: (sub) => later(() => deliver([sub], { title: 'الإشعارات تعمل', body: 'سنذكّرك بوردك ومراجعتك هنا.', url: '/home', tag: 'welcome' })),
    /** `from` asked `to` to compete, or agreed to it. */
    rival: (from, to, day) => later(async () => {
      const { rows: [r] } = await db.query('select name, exists (select 1 from rivals where user_id = $2 and rival_id = $1) as agreed from users where id = $1', [from, to])
      await notify(to, 'rival', `${r.agreed ? 'agreed' : 'asked'}:${from}:${day}`, r.agreed
        ? { title: 'بدأ التنافس!', body: `قُبل طلبك، والتنافس الآن بينك وبين ${r.name}`, url: '/compete' }
        : { title: 'طلب تنافس جديد', body: `وصلك طلب تنافس من ${r.name}`, url: '/compete' })
    }),
    /** `user` just finished `task`: warns the rivals who thereby lost the lead, once a day each. */
    lead: (user, task, day) => later(async () => {
      const points = (task.to_page - task.from_page + 1) * WORTH[task.kind]
      const { rows } = await db.query(SCORES, [user, weekOf(day)])
      const passed = rows.filter((r) => r.theirs > 0 && r.mine > r.theirs && r.mine - points <= r.theirs)
      if (!passed.length) return
      const { rows: [me] } = await db.query('select name from users where id = $1', [user])
      for (const r of passed) await notify(r.id, 'lead', `lead:${user}:${day}`, { title: 'انقلبت النتيجة!', body: `الصدارة الآن عند ${me.name}: ${r.mine} مقابل ${r.theirs}. ارجع وخذها`, url: '/compete' })
    }),
    /** Sends what is due at this hour. Safe to run again: each notification goes out once. */
    async tick(now = new Date()) {
      await db.query(`delete from notices where created_at < now() - interval '40 days'`)
      const { rows } = await db.query('select id, tz, remind_hour from users where exists (select 1 from push_subs where user_id = users.id)')
      for (const u of rows) {
        try {
          const { day, hour } = localTime(now, u.tz)
          if (hour >= u.remind_hour && hour <= u.remind_hour + LATE_HOURS) { await ward(u.id, day); await review(u.id, day) }
          if (day === weekOf(day) && hour >= RESULT_HOUR && hour <= RESULT_HOUR + LATE_HOURS) await result(u.id, day)
        } catch (e) { console.error('reminder failed:', e.message); report('تذكير', e) }
      }
    },
    settled: async () => { while (running.size) await Promise.all(running) },
  }
}

/** Ticks at the start of every hour only: a database that sleeps when idle stays asleep in between. */
export function startReminders(notifier) {
  let timer
  const run = () => {
    timer = setTimeout(run, 36e5 - (Date.now() % 36e5) + 5000)
    notifier.tick().catch((e) => console.error('reminders failed:', e.message))
  }
  run()
  return () => clearTimeout(timer)
}
