// Plain-HTTP login to Yabie's WSO2 Identity Server (OIDC Authorization Code + PKCE) — no browser.
// Shared by the Nuxt server and scripts/yabie-login.mjs.
//
// Flow: authorize → (follow redirects by hand) → login page → POST credentials (one or two steps)
//       → follow redirects until Location points at redirect_uri → read code+state (the last redirect to
//       backstage.yabie.com is NOT followed) → POST /oauth2/token with the PKCE verifier.
//
// It stops with a clear error on wrong credentials, two-factor, captcha or a changed login page, and never
// tries to get past them. ONE attempt per call. Secrets (password, cookies, sessionDataKey, code, verifier,
// tokens) are never logged — `onStep` only receives step names and HTTP statuses.
import { createHash, randomBytes } from 'node:crypto'
import { parse } from 'parse5'
import { YabieLoginError } from './errors.mjs'

const USER_AGENT = 'Mozilla/5.0 (compatible; ButikLyktanAdmin/1.0; +https://butiklyktan.se)'
const MAX_REDIRECTS = 15
const MAX_BODY = 600_000

const b64url = (buf) => Buffer.from(buf).toString('base64url')

// ---------------------------------------------------------------------------------------------------------
// Cookies (just enough of RFC 6265 for a login flow)
// ---------------------------------------------------------------------------------------------------------
class CookieJar {
  constructor() {
    /** @type {{ name: string, value: string, domain: string, path: string, secure: boolean }[]} */
    this.cookies = []
  }

  store(url, setCookieHeaders) {
    const u = new URL(url)
    for (const header of setCookieHeaders) {
      const [pair, ...attrs] = header.split(';').map((s) => s.trim())
      const eq = pair.indexOf('=')
      if (eq < 1) continue
      const cookie = { name: pair.slice(0, eq), value: pair.slice(eq + 1), domain: u.hostname, path: '/', secure: false }
      let expired = false
      for (const attr of attrs) {
        const [k, v = ''] = attr.split('=')
        const key = k.toLowerCase()
        if (key === 'domain' && v) cookie.domain = v.replace(/^\./, '').toLowerCase()
        else if (key === 'path' && v) cookie.path = v
        else if (key === 'secure') cookie.secure = true
        else if (key === 'max-age' && Number(v) <= 0) expired = true
        else if (key === 'expires' && Date.parse(v) < Date.now()) expired = true
      }
      this.cookies = this.cookies.filter((c) => !(c.name === cookie.name && c.domain === cookie.domain && c.path === cookie.path))
      if (!expired) this.cookies.push(cookie)
    }
  }

  header(url) {
    const u = new URL(url)
    return this.cookies
      .filter((c) => (u.hostname === c.domain || u.hostname.endsWith(`.${c.domain}`)) && u.pathname.startsWith(c.path) && (!c.secure || u.protocol === 'https:'))
      .map((c) => `${c.name}=${c.value}`)
      .join('; ')
  }
}

// ---------------------------------------------------------------------------------------------------------
// HTML (parse5): forms with their fields, and the visible text
// ---------------------------------------------------------------------------------------------------------
const walk = (node, visit) => {
  visit(node)
  for (const child of node.childNodes ?? []) walk(child, visit)
  if (node.content) walk(node.content, visit) // <template>
}
const attr = (node, name) => node.attrs?.find((a) => a.name === name)?.value

/** @returns {{ forms: { action: string, method: string, fields: { name: string, type: string, value: string }[] }[], text: string, html: string }} */
export const readPage = (html, baseUrl) => {
  const doc = parse(html)
  const forms = []
  const textParts = []

  // Visible text: everything except <script> and <style>.
  const collectText = (node) => {
    if (node.nodeName === 'script' || node.nodeName === 'style') return
    if (node.nodeName === '#text') textParts.push(node.value)
    for (const child of node.childNodes ?? []) collectText(child)
  }
  collectText(doc)

  walk(doc, (node) => {
    if (node.nodeName !== 'form') return
    const fields = []
    walk(node, (el) => {
      if (el.nodeName !== 'input') return
      const name = attr(el, 'name')
      if (!name) return
      fields.push({ name, type: (attr(el, 'type') ?? 'text').toLowerCase(), value: attr(el, 'value') ?? '' })
    })
    const action = attr(node, 'action')
    forms.push({ action: new URL(action || baseUrl, baseUrl).toString(), method: (attr(node, 'method') ?? 'get').toLowerCase(), fields })
  })

  return { forms, text: textParts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 6000), html }
}

const USERNAME_NAME = /^(username|user|userid|login|email|identifier)$/i
const isUserField = (f) => f.type !== 'hidden' && f.type !== 'password' && (USERNAME_NAME.test(f.name) || f.type === 'email')
const isPassField = (f) => f.type === 'password'
const OTP_FIELD = /^(otp|otpcode|otp_code|totp|totpcode|verificationcode|verification_code|smsotp|token|mfa|authcode)$/i

const TWO_FACTOR_TEXT = /(verification|authenticat\w*|security|one[- ]time|sms)\s*code|two[- ]factor|2fa|\btotp\b|\botp\b|bankid|tvåfaktor|verifieringskod/i
const BAD_CREDENTIALS_TEXT = /(invalid|incorrect|wrong)\s+(username|password|credentials)|login failed|authentication failed|login\.fail|felaktig|fel (användarnamn|lösenord)|ogiltig/i

// ---------------------------------------------------------------------------------------------------------
// The flow
// ---------------------------------------------------------------------------------------------------------
/**
 * @param {{
 *   username: string, password: string,
 *   config: { clientId: string, scope: string, authorizeUrl: string, tokenUrl: string, redirectUri: string },
 *   fetchImpl?: typeof fetch, timeoutMs?: number, onStep?: (step: string, status: number|string) => void
 * }} opts
 */
export const loginViaHttp = async ({ username, password, config, fetchImpl = fetch, timeoutMs = 15000, onStep = () => {} }) => {
  if (!username || !password) throw new YabieLoginError('no-credentials', 'YABIE_USERNAME / YABIE_PASSWORD saknas.')

  const jar = new CookieJar()
  const verifier = b64url(randomBytes(64)) // 86 chars
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const state = b64url(randomBytes(16))
  const nonce = b64url(randomBytes(16))

  /** One HTTP call; redirects are never followed automatically. */
  const send = async (method, url, step, form) => {
    const headers = { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8' }
    const cookie = jar.header(url)
    if (cookie) headers.Cookie = cookie
    let body
    if (form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded'
      body = new URLSearchParams(form).toString()
    }

    let response
    try {
      response = await fetchImpl(url, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) })
    } catch (err) {
      const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError'
      throw new YabieLoginError(timedOut ? 'timeout' : 'network', timedOut ? `Yabie svarade inte inom ${Math.round(timeoutMs / 1000)} s.` : 'Kunde inte nå Yabies inloggning.', step)
    }
    onStep(step, response.status)

    const setCookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
    if (setCookies.length) jar.store(url, setCookies)

    const location = response.headers.get('location')
    const isRedirect = response.status >= 300 && response.status < 400 && location
    const text = isRedirect ? '' : (await response.text()).slice(0, MAX_BODY)
    return { status: response.status, url, location: isRedirect ? new URL(location, url).toString() : null, text, json: () => JSON.parse(text) }
  }

  const isCallback = (url) => url.startsWith(config.redirectUri)

  /** Follows redirects by hand. Stops at the callback (without fetching it) or at a 200/4xx page. */
  const follow = async (response, step) => {
    let current = response
    for (let hops = 0; hops < MAX_REDIRECTS; hops++) {
      if (!current.location) return { page: current }
      if (isCallback(current.location)) return { callback: current.location }
      current = await send('GET', current.location, `${step}-redirect`)
    }
    throw new YabieLoginError('unexpected-page', 'För många omdirigeringar.', step)
  }

  /** Throws if the page is a captcha, a two-factor prompt or shows that the credentials were refused. */
  const inspect = (page, step) => {
    const read = readPage(page.text, page.url)
    const lowerHtml = page.text.toLowerCase()

    if (/g-recaptcha|h-captcha|data-sitekey|recaptcha\/api|hcaptcha\.com/.test(lowerHtml)) {
      throw new YabieLoginError('captcha', 'Inloggningen kräver captcha. Den kan inte automatiseras.', step)
    }
    const hasOtpField = read.forms.some((f) => f.fields.some((x) => OTP_FIELD.test(x.name)))
    if (hasOtpField || TWO_FACTOR_TEXT.test(read.text) || /totp|otp|mfa/i.test(new URL(page.url).pathname)) {
      throw new YabieLoginError('twofactor', 'Inloggningen kräver tvåfaktor/verifieringskod. Den kan inte automatiseras.', step)
    }
    const q = new URL(page.url).searchParams
    if (q.get('authFailure') === 'true' || q.get('authFailureMsg') || BAD_CREDENTIALS_TEXT.test(read.text)) {
      throw new YabieLoginError('bad-credentials', 'Yabie godkände inte inloggningsuppgifterna.', step)
    }
    return read
  }

  const hiddenFields = (form) => Object.fromEntries(form.fields.filter((f) => f.type === 'hidden').map((f) => [f.name, f.value]))

  // 1–2. Authorize, follow to the login page.
  const authorize = new URL(config.authorizeUrl)
  for (const [k, v] of Object.entries({
    response_type: 'code', client_id: config.clientId, redirect_uri: config.redirectUri, scope: config.scope,
    code_challenge: challenge, code_challenge_method: 'S256', state, nonce, response_mode: 'query'
  })) authorize.searchParams.set(k, v)

  let outcome = await follow(await send('GET', authorize.toString(), 'authorize'), 'authorize')
  if (outcome.page && outcome.page.status >= 400) throw new YabieLoginError('unexpected-page', `Inloggningssidan svarade ${outcome.page.status}.`, 'authorize')

  let steps = 1

  if (!outcome.callback) {
    // 3. The login form.
    let read = inspect(outcome.page, 'authorize')
    const userForm = read.forms.find((f) => f.fields.some(isPassField) && f.fields.some(isUserField))
    const userOnlyForm = read.forms.find((f) => f.fields.some(isUserField) && !f.fields.some(isPassField))

    if (userForm) {
      // 4a. One step: username and password together.
      const u = userForm.fields.find(isUserField)
      const p = userForm.fields.find(isPassField)
      outcome = await follow(await send('POST', userForm.action, 'login', { ...hiddenFields(userForm), [u.name]: username, [p.name]: password }), 'login')
    } else if (userOnlyForm) {
      // 4b. Two steps (identifier-first): username first, then a new form with the password.
      steps = 2
      const u = userOnlyForm.fields.find(isUserField)
      outcome = await follow(await send('POST', userOnlyForm.action, 'username', { ...hiddenFields(userOnlyForm), [u.name]: username }), 'username')
      if (outcome.callback) throw new YabieLoginError('unexpected-page', 'Inloggningen avslutades efter användarnamnet.', 'username')

      read = inspect(outcome.page, 'username')
      const passForm = read.forms.find((f) => f.fields.some(isPassField))
      if (!passForm) {
        // Back on a username-only form = the username was not accepted.
        if (read.forms.some((f) => f.fields.some(isUserField))) throw new YabieLoginError('bad-credentials', 'Yabie godkände inte användarnamnet.', 'username')
        throw new YabieLoginError('form-changed', 'Hittade inget lösenordsformulär efter användarnamnet – Yabie kan ha ändrat inloggningen.', 'username')
      }
      const p = passForm.fields.find(isPassField)
      const extra = passForm.fields.find(isUserField) ? { [passForm.fields.find(isUserField).name]: username } : {}
      outcome = await follow(await send('POST', passForm.action, 'password', { ...hiddenFields(passForm), ...extra, [p.name]: password }), 'password')
    } else {
      throw new YabieLoginError('form-changed', 'Hittade inget inloggningsformulär – Yabie kan ha ändrat sidan.', 'authorize')
    }

    // 5. After the submit: either the callback, or a page that explains why not.
    if (!outcome.callback) {
      const stepName = steps === 2 ? 'password' : 'login'
      const after = inspect(outcome.page, stepName)
      if (after.forms.some((f) => f.fields.some(isPassField))) throw new YabieLoginError('bad-credentials', 'Yabie godkände inte inloggningsuppgifterna.', stepName)
      throw new YabieLoginError('unexpected-page', 'Oväntad sida efter inloggningen.', stepName)
    }
  }

  // The callback URL is read, never fetched.
  const cb = new URL(outcome.callback)
  if (cb.searchParams.get('error')) throw new YabieLoginError('oauth-error', `Yabie avvisade inloggningen (${cb.searchParams.get('error')}).`, 'callback')
  if (cb.searchParams.get('state') !== state) throw new YabieLoginError('state-mismatch', 'Svaret hade fel state – avbryter av säkerhetsskäl.', 'callback')
  const code = cb.searchParams.get('code')
  if (!code) throw new YabieLoginError('no-code', 'Inloggningen gav ingen kod.', 'callback')

  // 6. Exchange the code (PKCE).
  const tokenResponse = await send('POST', config.tokenUrl, 'token', {
    grant_type: 'authorization_code', code, redirect_uri: config.redirectUri, client_id: config.clientId, code_verifier: verifier
  })
  let json = {}
  try { json = tokenResponse.json() } catch { /* handled below */ }
  if (tokenResponse.status !== 200 || !json.access_token) {
    throw new YabieLoginError('token-failed', `Kodväxlingen misslyckades (${tokenResponse.status}${json.error ? `: ${json.error}` : ''}).`, 'token')
  }

  const SAFE = ['token_type', 'expires_in', 'refresh_expires_in', 'refresh_token_expires_in', 'scope']
  return {
    tokens: {
      access_token: json.access_token,
      refresh_token: json.refresh_token ?? null,
      expires_at: Math.floor(Date.now() / 1000) + Number(json.expires_in ?? 3600),
      scope: json.scope ?? null,
      client_id: config.clientId
    },
    meta: { steps, twoFactorSeen: false, via: 'http', tokenResponse: Object.fromEntries(SAFE.filter((k) => k in json).map((k) => [k, json[k]])) }
  }
}
