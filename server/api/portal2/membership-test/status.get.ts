// MEMBERSHIP TEST — connection status towards Yabie. Returns no secrets.
import { yabieRequireSuperAdmin } from '../../../utils/yabie/guard'
import { yabieLoadConnection } from '../../../utils/yabie/store'
import { yabieCredentialsConfigured, yabieLoginMode, yabiePlaywrightAvailable } from '../../../utils/yabie/auth'

export default defineEventHandler(async (event) => {
  await yabieRequireSuperAdmin(event)

  const { tableReady, row } = await yabieLoadConnection()
  const expiresAt = row?.expires_at ?? null
  const secondsLeft = expiresAt ? Math.round((new Date(expiresAt).getTime() - Date.now()) / 1000) : null
  const hasRefreshToken = Boolean(row?.refresh_token_enc)

  return {
    tableReady,
    credentials: yabieCredentialsConfigured(),
    serverless: Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME),
    loginMode: yabieLoginMode(),
    playwrightAvailable: await yabiePlaywrightAvailable(),
    // "Connected" = a usable token, or one we can still refresh.
    connected: Boolean(row?.access_token_enc) && ((secondsLeft ?? -1) > 0 || hasRefreshToken),
    expiresAt,
    secondsLeft,
    hasRefreshToken,
    lastLoginAt: row?.last_login_at ?? null,
    lastRefreshAt: row?.last_refresh_at ?? null,
    lastFetchAt: row?.last_fetch_at ?? null,
    lastError: row?.last_error ?? null,
    loginMeta: row?.login_meta ?? {}
  }
})
