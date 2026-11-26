// A local imitation of WSO2 Identity Server's login flow, for testing httpLogin.mjs without touching Yabie.
// Scenarios: 'one-step' | 'two-step' | 'wrong-password' | 'wrong-username' | '2fa' | 'captcha' | 'changed-form'
//            | 'state-mismatch' | 'token-fail' | 'slow'
import http from 'node:http'
import { createHash, randomBytes } from 'node:crypto'

export const USER = 'integration-user'
export const PASS = 'correct horse battery staple'

const sha256b64url = (s) => createHash('sha256').update(s).digest('base64url')
const parseCookies = (h = '') => Object.fromEntries(h.split(';').map((c) => c.trim().split('=')).filter(([k]) => k))

const page = (body, extra = '') => `<!doctype html><html><head><title>Sign in</title><style>.x{color:red}</style>
<script>var html = '<form action="/bogus" method="post"><input name="username"><input type="password" name="password"></form>';</script></head>
<body>${extra}<form action="/search" method="get"><input type="text" name="q"></form>${body}</body></html>`

export const startMock = async (scenario, { refreshExpires } = {}) => {
  const sessions = new Map()
  const codes = new Map()
  const stats = { callbackHits: 0, requests: [], userAgents: new Set(), authorizationHeaders: 0, tokenBodies: [] }
  let base = ''

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    stats.requests.push(`${req.method} ${url.pathname}`)
    stats.userAgents.add(req.headers['user-agent'] ?? '')
    if (req.headers.authorization) stats.authorizationHeaders++
    const cookies = parseCookies(req.headers.cookie)
    let body = ''
    for await (const chunk of req) body += chunk
    const form = Object.fromEntries(new URLSearchParams(body))
    const redirect = (to, extraHeaders = {}) => { res.writeHead(302, { Location: to, ...extraHeaders }); res.end() }
    const html = (content, status = 200) => { res.writeHead(status, { 'content-type': 'text/html' }); res.end(content) }

    if (url.pathname === '/oauth/wso2') { stats.callbackHits++; return html('callback page') }

    if (url.pathname === '/oauth2/authorize') {
      if (scenario === 'slow' && !url.searchParams.get('sessionDataKey')) await new Promise((r) => setTimeout(r, 400))
      const key = url.searchParams.get('sessionDataKey')
      if (key) {
        const s = sessions.get(key)
        if (!s?.authenticated) return html('not authenticated', 400)
        const code = randomBytes(8).toString('hex')
        codes.set(code, s)
        return redirect(`${s.redirectUri}?code=${code}&state=${scenario === 'state-mismatch' ? 'tampered' : s.state}`)
      }
      const q = url.searchParams
      const ok = q.get('response_type') === 'code' && q.get('code_challenge_method') === 'S256' && q.get('code_challenge') && q.get('state') && q.get('nonce') && q.get('redirect_uri') && q.get('client_id') && q.get('scope') && q.get('response_mode') === 'query'
      if (!ok || q.has('sp') || q.has('tenantDomain')) return html('bad authorize request', 400)
      const id = randomBytes(6).toString('hex')
      sessions.set(id, { state: q.get('state'), challenge: q.get('code_challenge'), clientId: q.get('client_id'), redirectUri: q.get('redirect_uri'), authenticated: false })
      return redirect(`/commonauth/?sessionDataKey=${id}&type=oidc`, { 'Set-Cookie': `JSESSIONID=sess-${id}; Path=/; HttpOnly` })
    }

    if (url.pathname === '/commonauth/' && req.method === 'GET') {
      const key = url.searchParams.get('sessionDataKey')
      if (cookies.JSESSIONID !== `sess-${key}`) return html('missing session cookie', 400)
      return redirect(`/authenticationendpoint/login.do?sessionDataKey=${key}&sp=Backstage-Next_PRODUCTION&tenantDomain=carbon.super`, { 'Set-Cookie': `opbs=${randomBytes(4).toString('hex')}; Path=/` })
    }

    if (url.pathname === '/authenticationendpoint/login.do') {
      const key = url.searchParams.get('sessionDataKey')
      if (cookies.JSESSIONID !== `sess-${key}`) return html('missing session cookie', 400)
      const error = url.searchParams.get('authFailure') === 'true' ? '<div class="error">Login failed! Please recheck the username and password and try again.</div>' : ''
      const hidden = `<input type="hidden" name="sessionDataKey" value="${key}"><input type="hidden" name="sp" value="Backstage-Next_PRODUCTION">`
      if (scenario === 'changed-form') return html(page('<div id="root"></div>'))
      const captcha = scenario === 'captcha' ? '<div class="g-recaptcha" data-sitekey="abc"></div>' : ''
      if (scenario === 'two-step') return html(page(`${error}<form action="/commonauth" method="post">${hidden}<input type="text" id="usernameUserInput" name="username">${captcha}<button>Continue</button></form>`))
      return html(page(`${error}<form action="/commonauth" method="post">${hidden}<input type="text" name="username"><input type="password" name="password">${captcha}<button>Continue</button></form>`))
    }

    if (url.pathname === '/authenticationendpoint/totp.do') {
      return html(page('<h1>Enter the verification code</h1><form action="/commonauth" method="post"><input type="text" name="OTPCode"><button>Verify</button></form>'))
    }

    if (url.pathname === '/commonauth' && req.method === 'POST') {
      const key = form.sessionDataKey
      const s = sessions.get(key)
      if (!s || cookies.JSESSIONID !== `sess-${key}`) return html('bad session', 400)
      const fail = () => redirect(`/authenticationendpoint/login.do?authFailure=true&authFailureMsg=login.fail.message&sessionDataKey=${key}`)

      if (scenario === 'two-step' && form.password === undefined) {
        if (form.username !== USER) return fail()
        return html(page(`<form action="/commonauth" method="post"><input type="hidden" name="sessionDataKey" value="${key}"><input type="hidden" name="username" value="${USER}"><input type="password" name="password"><button>Continue</button></form>`))
      }
      if (form.username !== USER || form.password !== PASS || scenario === 'wrong-password') return fail()
      if (scenario === '2fa') return redirect(`/authenticationendpoint/totp.do?sessionDataKey=${key}`)
      s.authenticated = true
      return redirect(`/oauth2/authorize?sessionDataKey=${key}&type=oidc`)
    }

    if (url.pathname === '/oauth2/token' && req.method === 'POST') {
      stats.tokenBodies.push(form)
      res.setHeader('content-type', 'application/json')
      const s = codes.get(form.code)
      if (scenario === 'token-fail' || !s || form.grant_type !== 'authorization_code' || form.redirect_uri !== s.redirectUri || form.client_id !== s.clientId || !form.code_verifier || form.code_verifier.length < 43 || sha256b64url(form.code_verifier) !== s.challenge) {
        res.statusCode = 400
        return res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'secret-details-must-not-leak' }))
      }
      codes.delete(form.code)
      return res.end(JSON.stringify({ access_token: 'AT-SECRET-VALUE', refresh_token: 'RT-SECRET-VALUE', token_type: 'Bearer', expires_in: 3600, scope: 'openid', ...(refreshExpires ? { refresh_expires_in: refreshExpires } : {}), id_token: 'ID-SECRET' }))
    }

    html('not found', 404)
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
  return {
    stats,
    config: { clientId: 'client-abc', scope: 'openid profile', authorizeUrl: `${base}/oauth2/authorize`, tokenUrl: `${base}/oauth2/token`, redirectUri: `${base}/oauth/wso2` },
    close: () => new Promise((resolve) => server.close(resolve))
  }
}
