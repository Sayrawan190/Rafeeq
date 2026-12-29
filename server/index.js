import path from 'node:path'
import { buildApp } from './app.js'
import { startBackups } from './backup.js'
import { connect, schema } from './db.js'
import { googleAuth } from './google.js'
import { pushKeys, startReminders, webPush } from './notify.js'

try { process.loadEnvFile(new URL('../.env', import.meta.url)) } catch (e) { if (e.code !== 'ENOENT') throw e }
const env = process.env
if (!env.DATABASE_URL) { console.error('DATABASE_URL is missing: add it to .env'); process.exit(1) }

const google = googleAuth(env)
if (!google) { console.error('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are missing: add them to .env'); process.exit(1) }

const prod = env.NODE_ENV === 'production'
const db = connect(env.DATABASE_URL)
await db.query(schema)
const appUrl = env.APP_URL?.trim().replace(/\/$/, '') || null
const keys = await pushKeys(db)
const app = await buildApp({
  db,
  google,
  appUrl,
  // Push services want a contact address for the sender: the site itself.
  push: { publicKey: keys.publicKey, send: webPush(keys, appUrl?.startsWith('https:') ? appUrl : 'https://example.com') },
  adminPassword: env.ADMIN_PASSWORD ?? '',
  secureCookie: env.COOKIE_SECURE ? env.COOKIE_SECURE !== 'false' : prod,
  trustProxy: env.TRUST_PROXY === 'true',
  logger: prod ? { level: 'warn' } : false,
})
const port = Number(env.PORT || 3000)
await app.listen({ port, host: env.HOST || (prod ? '0.0.0.0' : '127.0.0.1') })
if (!env.ADMIN_PASSWORD?.trim()) console.warn('ADMIN_PASSWORD is missing: the dashboard at /admin stays closed')
else if (env.ADMIN_PASSWORD.trim().length < 10) console.warn('ADMIN_PASSWORD is short: use 10 characters or more')
const stopReminders = startReminders(app.notifier)
const stopBackups = startBackups({ db, dir: env.BACKUP_DIR?.trim() || path.resolve(import.meta.dirname, '../backups'), report: app.report })
console.log(`Rafeeq is running on http://localhost:${port}`)
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { stopReminders(); await app.close(); await stopBackups(); await app.settled(); await db.close(); process.exit(0) })
