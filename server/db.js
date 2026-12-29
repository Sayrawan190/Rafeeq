import fs from 'node:fs'
import pg from 'pg'

export const schema = fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')

export function connect(url) {
  // Neon links say sslmode=require; spell out full certificate checking.
  const u = new URL(url)
  if (['require', 'prefer', 'verify-ca'].includes(u.searchParams.get('sslmode'))) u.searchParams.set('sslmode', 'verify-full')
  const pool = new pg.Pool({ connectionString: u.href, max: 10, idleTimeoutMillis: 30000, connectionTimeoutMillis: 15000 })
  // Neon closes idle connections when it sleeps; the pool opens new ones on demand.
  pool.on('error', (e) => console.error('db connection dropped:', e.message))
  return {
    query: (sql, params) => pool.query(sql, params),
    async tx(fn) {
      const c = await pool.connect()
      // A borrowed connection reports its own loss. Unheard, that would stop the whole server.
      let lost = null
      const drop = (e) => { lost ??= e; console.error('db connection lost during a transaction:', e.message) }
      c.on('error', drop)
      try {
        await c.query('begin')
        const r = await fn(c)
        await c.query('commit')
        return r
      } catch (e) {
        await c.query('rollback').catch(() => {})
        throw e
      } finally {
        if (!lost) c.off('error', drop)
        c.release(lost ?? undefined)
      }
    },
    close: () => pool.end(),
  }
}
