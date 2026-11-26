// Tests for the HTTP login flow against a mock WSO2. Run: npm run test:yabie
import test from 'node:test'
import assert from 'node:assert/strict'
import { loginViaHttp } from '../httpLogin.mjs'
import { YabieLoginError } from '../errors.mjs'
import { startMock, USER, PASS } from './mockWso2.mjs'

const run = async (scenario, { password = PASS, username = USER, timeoutMs = 15000, refreshExpires } = {}) => {
  const mock = await startMock(scenario, { refreshExpires })
  const steps = []
  try {
    const result = await loginViaHttp({ username, password, config: mock.config, timeoutMs, onStep: (name, status) => steps.push(`${name}:${status}`) })
    return { result, mock, steps }
  } catch (error) {
    return { error, mock, steps }
  } finally {
    await mock.close()
  }
}
const expectError = (r, code, step) => {
  assert.ok(r.error instanceof YabieLoginError, `förväntade YabieLoginError, fick ${r.error}`)
  assert.equal(r.error.code, code)
  if (step) assert.equal(r.error.step, step)
  assert.match(r.error.message, /steg:/, 'felet ska ange i vilket steg det stannade')
}

test('ett steg: lyckad kodväxling', async () => {
  const r = await run('one-step', { refreshExpires: 86400 })
  assert.equal(r.error, undefined)
  assert.equal(r.result.tokens.access_token, 'AT-SECRET-VALUE')
  assert.equal(r.result.tokens.refresh_token, 'RT-SECRET-VALUE')
  assert.equal(r.result.meta.steps, 1)
  assert.equal(r.result.meta.twoFactorSeen, false)
  assert.equal(r.result.meta.via, 'http')
  assert.equal(r.result.meta.tokenResponse.refresh_expires_in, 86400)
  assert.ok(Math.abs(r.result.tokens.expires_at - (Date.now() / 1000 + 3600)) < 5)
  assert.equal(r.mock.stats.callbackHits, 0, 'sista omdirigeringen till backstage får INTE följas')
})

test('två steg (identifier-first): lyckad kodväxling', async () => {
  const r = await run('two-step')
  assert.equal(r.error, undefined)
  assert.equal(r.result.meta.steps, 2)
  assert.ok(r.steps.some((s) => s.startsWith('username:')) && r.steps.some((s) => s.startsWith('password:')))
  assert.equal(r.mock.stats.callbackHits, 0)
})

test('refresh_expires_in saknas → inte angiven i metan', async () => {
  const r = await run('one-step')
  assert.equal('refresh_expires_in' in r.result.meta.tokenResponse, false)
})

test('fel lösenord (ett steg) → bad-credentials i steget login', async () => {
  expectError(await run('one-step', { password: 'fel' }), 'bad-credentials', 'login')
})

test('fel lösenord (två steg) → bad-credentials i steget password', async () => {
  expectError(await run('two-step', { password: 'fel' }), 'bad-credentials', 'password')
})

test('fel användarnamn (två steg) → bad-credentials i steget username', async () => {
  expectError(await run('two-step', { username: 'nobody' }), 'bad-credentials', 'username')
})

test('tvåfaktorssida → twofactor, inget försök att komma förbi', async () => {
  const r = await run('2fa')
  expectError(r, 'twofactor')
  assert.equal(r.mock.stats.callbackHits, 0)
  assert.equal(r.mock.stats.tokenBodies.length, 0)
})

test('captcha → captcha', async () => {
  expectError(await run('captcha'), 'captcha', 'authorize')
})

test('inloggningssidan har ändrat form → form-changed', async () => {
  expectError(await run('changed-form'), 'form-changed', 'authorize')
})

test('fel state i svaret → state-mismatch, ingen kodväxling', async () => {
  const r = await run('state-mismatch')
  expectError(r, 'state-mismatch', 'callback')
  assert.equal(r.mock.stats.tokenBodies.length, 0)
})

test('tokenendpointen nekar → token-failed utan att läcka detaljer', async () => {
  const r = await run('token-fail')
  expectError(r, 'token-failed', 'token')
  assert.match(r.error.message, /invalid_grant/)
  assert.doesNotMatch(r.error.message, /secret-details/)
})

test('timeout per anrop → timeout', async () => {
  expectError(await run('slow', { timeoutMs: 120 }), 'timeout', 'authorize')
})

test('PKCE, cookies och tomma parametrar: servern fick rätt anrop', async () => {
  const r = await run('one-step')
  const body = r.mock.stats.tokenBodies[0]
  assert.equal(body.grant_type, 'authorization_code')
  assert.equal(body.client_id, 'client-abc')
  assert.ok(body.code_verifier.length >= 43 && body.code_verifier.length <= 128)
  assert.equal(r.mock.stats.authorizationHeaders, 0, 'inget Authorization-huvud under inloggningen')
  assert.ok([...r.mock.stats.userAgents].every((ua) => ua.startsWith('Mozilla/5.0')), 'vanlig User-Agent')
})

test('inga hemligheter i stegloggen eller felen', async () => {
  const ok = await run('one-step')
  const bad = await run('one-step', { password: 'hemligt-fel-losenord' })
  const all = [...ok.steps, ...bad.steps, bad.error.message].join('\n')
  for (const secret of [PASS, 'hemligt-fel-losenord', 'AT-SECRET', 'RT-SECRET', 'sessionDataKey', 'code_verifier', 'JSESSIONID']) assert.ok(!all.includes(secret), `läckte ${secret}`)
  assert.ok(ok.steps.every((s) => /^[a-z-]+:\d{3}$/.test(s)), 'bara stegnamn och HTTP-status')
})

test('inga användaruppgifter → no-credentials utan nätverksanrop', async () => {
  const mock = await startMock('one-step')
  try {
    await assert.rejects(loginViaHttp({ username: '', password: '', config: mock.config }), (e) => e.code === 'no-credentials')
    assert.equal(mock.stats.requests.length, 0)
  } finally {
    await mock.close()
  }
})
