// npm run backup                          makes a copy now
// npm run restore -- backups/<file>       puts a copy into an empty database
// npm run restore -- backups/<file> --replace   puts it in place of what is there, after saving that first
import path from 'node:path'
import { backup, restore } from '../server/backup.js'
import { connect } from '../server/db.js'

try { process.loadEnvFile(new URL('../.env', import.meta.url)) } catch (e) { if (e.code !== 'ENOENT') throw e }
if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is missing: add it to .env'); process.exit(1) }
const [job, file, option] = process.argv.slice(2)
const dir = process.env.BACKUP_DIR?.trim() || path.resolve(import.meta.dirname, '../backups')
const db = connect(process.env.DATABASE_URL)
try {
  if (job === 'restore') {
    if (!file) throw new Error('name the file: npm run restore -- backups/rafeeq-<date>.gz')
    const replace = option === '--replace'
    // Kept apart, so it can neither overwrite a weekly copy nor push one out.
    if (replace) console.log(`Saved what was there: ${(await backup(db, path.join(dir, 'before-restore', String(Date.now())))).file}`)
    console.log(`Restored ${await restore(db, file, { replace })} rows`)
  } else {
    const r = await backup(db, dir)
    console.log(`Saved ${r.rows} rows: ${r.file}`)
  }
} catch (e) {
  console.error(e.message === 'the database is not empty' ? 'The database is not empty, so nothing was changed. Add --replace to put the copy in its place.' : `Failed: ${e.message}`)
  process.exitCode = 1
} finally { await db.close() }
