// Headless login to Backstage (Yabie) with Playwright. ONE attempt per call, no retries.
// Reads credentials from the caller, never logs them. Stops with a clear error on two-factor, captcha or
// wrong credentials – nothing is bypassed.
//
// Shared by the Nuxt server (dynamic import of "playwright") and scripts/yabie-login.mjs.

import { YabieLoginError } from './errors.mjs'


const BACKSTAGE = 'https://backstage.yabie.com'
const USER_INPUT = 'input[name="username"], #usernameUserInput, input[type="email"], input[autocomplete="username"]'
const PASS_INPUT = 'input[type="password"]'
const SUBMIT = /continue|next|sign in|log in|logga in|fortsätt|nästa/i

const TWO_FACTOR = /(verification|authenticat(?:ion|or)|security|sms|one[- ]time)\s*code|two[- ]factor|2fa|\botp\b|totp|bankid|verifieringskod|tvåfaktor/i
const BAD_CREDENTIALS = /invalid (?:username|password|credentials)|incorrect|login failed|authentication failed|wrong (?:username|password)|felaktig|fel användarnamn|fel lösenord|ogiltig/i
const CAPTCHA = 'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], .g-recaptcha, .h-captcha, [data-sitekey]'

// Only harmless fields of the token response are kept (never the tokens themselves).
const SAFE_TOKEN_FIELDS = ['token_type', 'expires_in', 'refresh_expires_in', 'refresh_token_expires_in', 'scope']

/**
 * @param {{ playwright: any, username: string, password: string, timeoutMs?: number }} opts
 * @returns {Promise<{ tokens: { access_token: string, refresh_token: string|null, expires_at: number, scope: string|null, client_id: string|null }, meta: { steps: 1|2, twoFactorSeen: boolean, tokenResponse: Record<string, unknown> } }>}
 */
export const loginToYabie = async ({ playwright, username, password, timeoutMs = 60000 }) => {
  if (!username || !password) throw new YabieLoginError('no-credentials', 'YABIE_USERNAME / YABIE_PASSWORD saknas.')

  let browser
  try {
    browser = await playwright.chromium.launch({ headless: true })
  } catch (err) {
    throw new YabieLoginError('no-browser', `Kunde inte starta webbläsaren. Kör "npx playwright install chromium" först. (${String(err?.message ?? err).split('\n')[0]})`)
  }

  try {
    const page = await (await browser.newContext()).newPage()
    page.setDefaultTimeout(20000)

    let tokenResponse = {}
    page.on('response', async (response) => {
      try {
        if (response.request().method() !== 'POST' || !response.url().includes('/oauth2/token')) return
        const json = await response.json()
        tokenResponse = Object.fromEntries(SAFE_TOKEN_FIELDS.filter((k) => k in json).map((k) => [k, json[k]]))
      } catch {
        // not JSON / already consumed – the localStorage copy is what we rely on
      }
    })

    await page.goto(BACKSTAGE, { waitUntil: 'domcontentloaded' })
    await page.waitForURL(/idp-mgt\.yabie\.com/, { timeout: 30000 })

    const bodyText = async () => ((await page.locator('body').innerText().catch(() => '')) || '').slice(0, 4000)
    const assertNoBlocker = async () => {
      if (await page.locator(CAPTCHA).count()) throw new YabieLoginError('captcha', 'Inloggningen kräver captcha. Den kan inte automatiseras.')
      const text = await bodyText()
      if (TWO_FACTOR.test(text)) throw new YabieLoginError('twofactor', 'Inloggningen kräver tvåfaktor/verifieringskod. Den kan inte automatiseras.')
      return text
    }

    // Either the username field, or (rarely) only the password field is shown first.
    await page.locator(`${USER_INPUT}, ${PASS_INPUT}`).first().waitFor({ state: 'visible' })
    await assertNoBlocker()

    const clickSubmit = async () => {
      const byRole = page.getByRole('button', { name: SUBMIT }).first()
      if (await byRole.count()) await byRole.click()
      else await page.locator('button[type="submit"], input[type="submit"]').first().click()
    }

    let steps = 1
    const userField = page.locator(USER_INPUT).first()
    if (await userField.isVisible().catch(() => false)) {
      await userField.fill(username)
      if (await page.locator(PASS_INPUT).first().isVisible().catch(() => false)) {
        await page.locator(PASS_INPUT).first().fill(password)
      } else {
        // Two-step login: username first, then the password page.
        steps = 2
        await clickSubmit()
        await page.locator(PASS_INPUT).first().waitFor({ state: 'visible' }).catch(async () => {
          await assertNoBlocker()
          const text = await bodyText()
          if (BAD_CREDENTIALS.test(text)) throw new YabieLoginError('bad-credentials', 'Yabie godkände inte användarnamnet.')
          throw new YabieLoginError('unexpected-page', 'Hittade inget lösenordsfält efter användarnamnet.')
        })
        await page.locator(PASS_INPUT).first().fill(password)
      }
    } else {
      await page.locator(PASS_INPUT).first().fill(password)
    }
    await clickSubmit()

    // Wait for the dashboard; on the way, stop on blockers or rejected credentials.
    const deadline = Date.now() + timeoutMs
    let twoFactorSeen = false
    while (Date.now() < deadline) {
      if (/backstage\.yabie\.com\/.*dashboard/.test(page.url())) break
      if (/idp-mgt\.yabie\.com/.test(page.url())) {
        try {
          await assertNoBlocker()
        } catch (err) {
          twoFactorSeen = err.code === 'twofactor'
          throw err
        }
        const text = await bodyText()
        if (BAD_CREDENTIALS.test(text)) throw new YabieLoginError('bad-credentials', 'Yabie godkände inte inloggningsuppgifterna.')
      }
      await page.waitForTimeout(750)
    }
    if (!/backstage\.yabie\.com\/.*dashboard/.test(page.url())) throw new YabieLoginError('timeout', 'Kom inte fram till Backstages dashboard i tid.')

    // Backstage writes the OIDC user to localStorage a moment after the redirect.
    let raw = null
    for (let i = 0; i < 20 && !raw; i++) {
      raw = await page.evaluate(() => {
        const k = Object.keys(localStorage).find((x) => x.startsWith('oidc.user:'))
        return k ? { key: k, value: localStorage.getItem(k) } : null
      })
      if (!raw) await page.waitForTimeout(750)
    }
    if (!raw?.value) throw new YabieLoginError('no-token', 'Hittade ingen inloggning i Backstages localStorage.')

    const user = JSON.parse(raw.value)
    if (!user.access_token) throw new YabieLoginError('no-token', 'Svaret saknade access_token.')

    return {
      tokens: {
        access_token: user.access_token,
        refresh_token: user.refresh_token ?? null,
        expires_at: Number(user.expires_at),
        scope: user.scope ?? null,
        client_id: raw.key.split(':').pop() ?? null
      },
      meta: { steps, twoFactorSeen, tokenResponse }
    }
  } finally {
    await browser.close().catch(() => {})
  }
}
