// MEMBERSHIP TEST – log in to Yabie over plain HTTP (OIDC Authorization Code + PKCE, no browser) and store
// the tokens, encrypted, in the database. The admin panel then refreshes them automatically.
//
//   npm run yabie:login            (reserve with a real browser: npm run yabie:login:browser)
//
// Needs YABIE_USERNAME, YABIE_PASSWORD, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and NUXT_SESSION_PASSWORD
// (or YABIE_TOKEN_KEY) in .env. ONE attempt, no retries. Prints no tokens, cookies or credentials.
import { createClient } from '@supabase/supabase-js'
import { loadYabieConfig } from '../server/utils/yabie/config.mjs'
import { loginViaHttp } from '../server/utils/yabie/httpLogin.mjs'
import { encryptToken } from '../server/utils/yabie/crypto.mjs'

const need = ['YABIE_USERNAME', 'YABIE_PASSWORD', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']
const missing = need.filter((k) => !process.env[k])
if (missing.length) {
  console.error(`Saknas i miljön: ${missing.join(', ')}`)
  process.exit(1)
}

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
await supabase.from('yabie_connection').upsert({ id: 1, last_login_attempt_at: new Date().toISOString() }, { onConflict: 'id' })

try {
  const config = await loadYabieConfig()
  const { tokens, meta } = await loginViaHttp({
    username: process.env.YABIE_USERNAME,
    password: process.env.YABIE_PASSWORD,
    config,
    onStep: (step, status) => console.log(`  ${step}: ${status}`)
  })
  const { error } = await supabase.from('yabie_connection').upsert({
    id: 1,
    access_token_enc: encryptToken(tokens.access_token),
    ...(tokens.refresh_token ? { refresh_token_enc: encryptToken(tokens.refresh_token) } : {}),
    expires_at: new Date(tokens.expires_at * 1000).toISOString(),
    scope: tokens.scope,
    client_id: tokens.client_id,
    last_login_at: new Date().toISOString(),
    last_error: null,
    login_meta: { ...meta, loginAt: new Date().toISOString(), via: 'http', script: true },
    updated_at: new Date().toISOString()
  }, { onConflict: 'id' })
  if (error) throw new Error(error.message)
  console.log(`Inloggad. Steg: ${meta.steps}. Tvåfaktor sedd: nej. refresh_expires_in: ${meta.tokenResponse.refresh_expires_in ?? 'ej angiven'}. Token gäller till ${new Date(tokens.expires_at * 1000).toLocaleString('sv-SE')}.`)
} catch (err) {
  await supabase.from('yabie_connection').upsert({ id: 1, last_error: `Inloggning: ${err.message}`, updated_at: new Date().toISOString() }, { onConflict: 'id' })
  console.error(`Inloggningen misslyckades (${err.code ?? 'fel'}): ${err.message}`)
  process.exit(1)
}
