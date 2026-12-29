import { createHash } from 'node:crypto'

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN = 'https://oauth2.googleapis.com/token'

/** Sign in with Google (OpenID Connect, code flow with PKCE), or null when the keys are missing. */
export function googleAuth(env, request = fetch) {
  const id = env.GOOGLE_CLIENT_ID?.trim(), secret = env.GOOGLE_CLIENT_SECRET?.trim()
  if (!id || !secret) return null
  return {
    url: ({ redirect, state, nonce, verifier }) => `${AUTH}?${new URLSearchParams({
      client_id: id, redirect_uri: redirect, response_type: 'code', scope: 'openid email profile', state, nonce, prompt: 'select_account',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    })}`,
    /** Trades the code for the person's identity. Throws unless Google vouches for the email. */
    async identity({ code, redirect, nonce, verifier }) {
      const r = await request(TOKEN, {
        method: 'POST', signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(`Google token request failed: ${r.status} ${data.error ?? ''}`)
      // The token comes straight from Google over TLS, so its claims are checked but not its signature (OIDC Core 3.1.3.7).
      const c = JSON.parse(Buffer.from(String(data.id_token).split('.')[1] ?? '', 'base64url').toString())
      if (!['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) || c.aud !== id || !(c.exp * 1000 > Date.now()) || c.nonce !== nonce) throw new Error('Google token rejected')
      if (!c.sub || !c.email || c.email_verified !== true) throw new Error('Google account has no verified email')
      const email = c.email.trim().toLowerCase()
      return { sub: c.sub, email, name: (c.given_name || c.name || email.split('@')[0]).trim().slice(0, 80) }
    },
  }
}
