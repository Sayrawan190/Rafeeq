import { createHash, randomBytes } from 'node:crypto'

export const newToken = () => randomBytes(32).toString('base64url')
export const hashToken = (t) => createHash('sha256').update(t).digest('hex')
/** Today on the owner's clock, for the few things that belong to no one user's day. */
export const TZ = 'Asia/Riyadh'
/** An error whose message is meant for the user. */
export const fail = (status, message) => Object.assign(new Error(message), { statusCode: status, expose: true })
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && s >= '1900' && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s

// PostgreSQL cannot keep a NUL character in a text.
export const str = (minLength, maxLength) => ({ type: 'string', minLength, maxLength, pattern: '^[^\\u0000]*$' })
export const int = (minimum, maximum) => ({ type: 'integer', minimum, maximum })
export const body = (properties, required = Object.keys(properties)) => ({ body: { type: 'object', properties, required, additionalProperties: false } })
export const params = (properties) => ({ params: { type: 'object', properties, required: Object.keys(properties) } })

/** Work that must neither delay an answer nor break it. */
export function background() {
  const running = new Set()
  return {
    run(work) {
      const p = work().catch((e) => console.error('background work failed:', e.message)).finally(() => running.delete(p))
      running.add(p)
    },
    settled: async () => { while (running.size) await Promise.all(running) },
  }
}
