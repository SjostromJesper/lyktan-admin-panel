// MEMBERSHIP TEST – the one-row `yabie_connection` table (encrypted tokens + status). Migration 0050.
import { decryptToken, encryptToken } from './crypto.mjs'

export type Connection = {
  access_token_enc: string | null
  refresh_token_enc: string | null
  expires_at: string | null
  scope: string | null
  client_id: string | null
  last_login_at: string | null
  last_login_attempt_at: string | null
  last_refresh_at: string | null
  last_fetch_at: string | null
  last_error: string | null
  login_meta: Record<string, unknown>
}

const TABLE_MISSING = /yabie_connection|does not exist|schema cache/

export const yabieLoadConnection = async (): Promise<{ tableReady: boolean, row: Connection | null }> => {
  const { data, error } = await useSupabaseAdmin().from('yabie_connection').select('*').eq('id', 1).maybeSingle()
  if (error) {
    if (TABLE_MISSING.test(error.message)) return { tableReady: false, row: null }
    throw createError({ statusCode: 500, statusMessage: error.message })
  }
  return { tableReady: true, row: (data as Connection | null) ?? null }
}

/** Merge fields into the single row (creates it on first use). Never pass plaintext tokens here. */
export const yabieUpdateConnection = async (fields: Partial<Connection>) => {
  const { error } = await useSupabaseAdmin().from('yabie_connection').upsert({ id: 1, ...fields, updated_at: new Date().toISOString() }, { onConflict: 'id' })
  if (error) throw createError({ statusCode: 500, statusMessage: TABLE_MISSING.test(error.message) ? 'Kör migration 0050 i Supabase först' : error.message })
}

export type TokenSet = { access_token: string, refresh_token: string | null, expires_at: number, scope: string | null, client_id?: string | null }

export const yabieSaveTokens = async (tokens: TokenSet, extra: Partial<Connection> = {}) => {
  await yabieUpdateConnection({
    access_token_enc: encryptToken(tokens.access_token),
    // Keep the old refresh token if the response did not rotate it.
    ...(tokens.refresh_token ? { refresh_token_enc: encryptToken(tokens.refresh_token) } : {}),
    expires_at: new Date(tokens.expires_at * 1000).toISOString(),
    scope: tokens.scope,
    ...(tokens.client_id ? { client_id: tokens.client_id } : {}),
    last_error: null,
    ...extra
  })
}

export const yabieReadTokens = (row: Connection) => ({
  accessToken: row.access_token_enc ? decryptToken(row.access_token_enc) : null,
  refreshToken: row.refresh_token_enc ? decryptToken(row.refresh_token_enc) : null
})

export const yabieClearTokens = async () => {
  await yabieUpdateConnection({ access_token_enc: null, refresh_token_enc: null, expires_at: null, scope: null })
}
