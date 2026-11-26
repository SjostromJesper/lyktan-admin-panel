// MEMBERSHIP TEST – Yabie authentication: token lookup/refresh and the Playwright login.
// Runs on the server only. Never logs tokens, passwords or customer data.
import { loadYabieConfig } from './config.mjs'
import { YabieLoginError } from './errors.mjs'
import { loginViaHttp } from './httpLogin.mjs'
import { loginToYabie } from './loginCore.mjs'
import { yabieLoadConnection, yabieReadTokens, yabieSaveTokens, yabieUpdateConnection } from './store'

export class YabieAuthError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

const REFRESH_MARGIN_S = 5 * 60
const LOGIN_COOLDOWN_MS = 10 * 60 * 1000
let configCache: { value: Awaited<ReturnType<typeof loadYabieConfig>>, expiresAt: number } | null = null

/** Backstage's public config tells us client id, scope and API base — never hard-coded here. */
export const yabieConfig = async () => {
  if (configCache && Date.now() < configCache.expiresAt) return configCache.value
  try {
    const value = await loadYabieConfig()
    configCache = { value, expiresAt: Date.now() + 60 * 60 * 1000 }
    return value
  } catch (err: any) {
    throw new YabieAuthError('config', err?.message ?? 'Kunde inte läsa Backstages config.')
  }
}

let refreshInFlight: Promise<string> | null = null

/** POST /oauth2/token with grant_type=refresh_token. Saves the new tokens (and whatever lifetime info is returned). */
export const yabieRefresh = (): Promise<string> => {
  if (refreshInFlight) return refreshInFlight

  refreshInFlight = (async () => {
    const { row } = await yabieLoadConnection()
    const refreshToken = row ? yabieReadTokens(row).refreshToken : null
    if (!row || !refreshToken) throw new YabieAuthError('no-refresh', 'Ingen refresh token sparad – logga in mot Yabie.')

    const cfg = await yabieConfig()
    const response = await fetch(cfg.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'refresh_token', client_id: row.client_id || cfg.clientId, refresh_token: refreshToken })
    })
    const json: any = await response.json().catch(() => ({}))

    if (!response.ok || !json.access_token) {
      await yabieUpdateConnection({ last_error: `Förnyelsen misslyckades (${response.status}${json.error ? `: ${json.error}` : ''}).` })
      throw new YabieAuthError('refresh-failed', `Förnyelsen av token misslyckades (${response.status}${json.error ? `: ${json.error}` : ''}).`)
    }

    const expiresAt = Math.floor(Date.now() / 1000) + Number(json.expires_in ?? 3600)
    const lifetimes = Object.fromEntries(['expires_in', 'refresh_expires_in', 'refresh_token_expires_in'].filter((k) => k in json).map((k) => [k, json[k]]))
    await yabieSaveTokens(
      { access_token: json.access_token, refresh_token: json.refresh_token ?? null, expires_at: expiresAt, scope: json.scope ?? row.scope },
      { last_refresh_at: new Date().toISOString(), login_meta: { ...row.login_meta, refreshResponse: lifetimes } }
    )
    return json.access_token as string
  })().finally(() => {
    refreshInFlight = null
  })

  return refreshInFlight
}

const importPlaywright = async () => {
  if (process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    throw new YabieLoginError('serverless', 'Inloggningen kräver en webbläsare (Playwright) och kan inte köras här (serverless). Kör adminpanelen lokalt, eller kör "npm run yabie:login" lokalt – tokens sparas i databasen och förnyas sedan automatiskt här.')
  }
  try {
    // Variable specifier on purpose: the bundler must not try to include Playwright.
    const specifier = 'playwright'
    return await import(/* @vite-ignore */ specifier)
  } catch {
    throw new YabieLoginError('no-playwright', 'Playwright är inte installerat. Kör "npm install" och "npx playwright install chromium".')
  }
}

export const yabieCredentialsConfigured = () => ({ username: Boolean(process.env.YABIE_USERNAME), password: Boolean(process.env.YABIE_PASSWORD) })

/** True when the Playwright package can be loaded in this environment (the browser binary is checked at launch). */
export const yabiePlaywrightAvailable = async () => {
  try {
    await importPlaywright()
    return true
  } catch {
    return false
  }
}

/** Which login runs: plain HTTP (default, works in serverless) or the Playwright reserve (YABIE_LOGIN_MODE=browser). */
export const yabieLoginMode = () => (process.env.YABIE_LOGIN_MODE === 'browser' ? 'browser' : 'http')

/**
 * One login attempt. `manual` = a person pressed the button (no cooldown);
 * automatic attempts (token refresh failed) wait at least 10 minutes between tries.
 */
export const yabieLogin = async ({ manual }: { manual: boolean }) => {
  const { tableReady, row } = await yabieLoadConnection()
  if (!tableReady) throw new YabieAuthError('migration', 'Kör migration 0050 i Supabase först.')

  if (!manual && row?.last_login_attempt_at && Date.now() - new Date(row.last_login_attempt_at).getTime() < LOGIN_COOLDOWN_MS) {
    throw new YabieAuthError('cooldown', 'Ett inloggningsförsök gjordes nyss – väntar innan nästa. Logga in manuellt vid behov.')
  }

  const username = process.env.YABIE_USERNAME ?? ''
  const password = process.env.YABIE_PASSWORD ?? ''
  if (!username || !password) throw new YabieAuthError('no-credentials', 'YABIE_USERNAME / YABIE_PASSWORD är inte satta i miljön.')

  const mode = yabieLoginMode()
  const playwright = mode === 'browser' ? await importPlaywright() : null
  const cfg = mode === 'http' ? await yabieConfig() : null
  await yabieUpdateConnection({ last_login_attempt_at: new Date().toISOString() })

  try {
    const { tokens, meta } = mode === 'http'
      // Only step names and HTTP statuses are logged — never passwords, cookies, codes or tokens.
      ? await loginViaHttp({ username, password, config: cfg!, onStep: (step, status) => console.info(`[yabie] login ${step}: ${status}`) })
      : await loginToYabie({ playwright, username, password })
    await yabieSaveTokens(tokens, { last_login_at: new Date().toISOString(), login_meta: { ...(row?.login_meta ?? {}), ...meta, loginAt: new Date().toISOString() } })
  } catch (err: any) {
    // Keep only the message (it never contains credentials) and the error code.
    await yabieUpdateConnection({ last_error: `Inloggning: ${err?.message ?? 'misslyckades'}`, login_meta: { ...(row?.login_meta ?? {}), lastLoginErrorCode: err?.code ?? 'unknown', twoFactorSeen: err?.code === 'twofactor' ? true : (row?.login_meta as any)?.twoFactorSeen ?? false } })
    throw err instanceof YabieLoginError ? new YabieAuthError(err.code, err.message) : err
  }
}

/** Returns a valid access token: reuse, refresh (< 5 min left) or — if allowed — log in again. */
export const yabieGetAccessToken = async ({ allowLogin }: { allowLogin: boolean }): Promise<string> => {
  const { tableReady, row } = await yabieLoadConnection()
  if (!tableReady) throw new YabieAuthError('migration', 'Kör migration 0050 i Supabase först.')

  const tokens = row ? yabieReadTokens(row) : { accessToken: null, refreshToken: null }
  const secondsLeft = row?.expires_at ? (new Date(row.expires_at).getTime() - Date.now()) / 1000 : -1

  if (tokens.accessToken && secondsLeft > REFRESH_MARGIN_S) return tokens.accessToken

  if (tokens.refreshToken) {
    try {
      return await yabieRefresh()
    } catch (err) {
      if (!allowLogin) throw err
    }
  } else if (!allowLogin) {
    throw new YabieAuthError('not-connected', 'Inte inloggad mot Yabie. Tryck "Logga in mot Yabie".')
  }

  // Refresh failed (or there is nothing to refresh): a fresh login, once.
  await yabieLogin({ manual: false })
  const after = await yabieLoadConnection()
  const token = after.row ? yabieReadTokens(after.row).accessToken : null
  if (!token) throw new YabieAuthError('not-connected', 'Inloggningen gav ingen token.')
  return token
}
