<script setup lang="ts">
// MEMBERSHIP TEST – proof that we can fetch POS purchases from Yabie and compute XP (1 kr = 1 XP).
// TEST ONLY. Built on Yabie's unofficial API; everything runs on the server (see server/utils/yabie/README.md).
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – MEMBERSHIP TEST' })

type Status = {
  tableReady: boolean
  credentials: { username: boolean, password: boolean }
  serverless: boolean
  loginMode: 'http' | 'browser'
  playwrightAvailable: boolean
  connected: boolean
  expiresAt: string | null
  secondsLeft: number | null
  hasRefreshToken: boolean
  lastLoginAt: string | null
  lastRefreshAt: string | null
  lastFetchAt: string | null
  lastError: string | null
  loginMeta: Record<string, any>
}
type Row = { yabieId: string, orderNumber: string, createdAt: string, totalSek: number, state: string, type: string, isParked: boolean, member: string | null, xp: number, gives: boolean, xpReason: string }
type Result = {
  date: string
  orders: Row[]
  summary: { count: number, revenueSek: number, totalSekAll: number, xp: number, withMember: number, withoutMember: number }
  states: { state: string, count: number, gives: boolean, totalSek: number }[]
  types: string[]
  customerShape: unknown
}

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const date = ref(today)

const { data: status, refresh: refreshStatus, error: statusError } = await useFetch<Status>('/api/portal2/membership-test/status')
const result = ref<Result | null>(null)
const busy = ref<'' | 'login' | 'logout' | 'fetch'>('')
const errorText = ref('')

const fail = (err: any, fallback: string) => {
  errorText.value = err?.data?.statusMessage || fallback
}

const login = async () => {
  busy.value = 'login'
  errorText.value = ''
  try {
    await $fetch('/api/portal2/membership-test/login', { method: 'POST' })
  } catch (err) {
    fail(err, 'Inloggningen misslyckades.')
  } finally {
    busy.value = ''
    await refreshStatus()
  }
}
const logout = async () => {
  if (!window.confirm('Glömma den sparade Yabie-inloggningen?')) return
  busy.value = 'logout'
  try {
    await $fetch('/api/portal2/membership-test/logout', { method: 'POST' })
  } finally {
    busy.value = ''
    await refreshStatus()
  }
}
const fetchOrders = async () => {
  busy.value = 'fetch'
  errorText.value = ''
  try {
    result.value = await $fetch<Result>('/api/portal2/membership-test/orders', { query: { date: date.value } })
  } catch (err) {
    result.value = null
    fail(err, 'Kunde inte hämta ordrar.')
  } finally {
    busy.value = ''
    await refreshStatus()
  }
}

const dt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'Europe/Stockholm' }) : '–')
const time = (iso: string) => new Date(iso).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' })
const kr = (n: number) => `${n.toLocaleString('sv-SE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} kr`
const expiry = computed(() => {
  const s = status.value?.secondsLeft
  if (s == null) return '–'
  if (s <= 0) return `gick ut ${dt(status.value!.expiresAt)}`
  return `${dt(status.value!.expiresAt)} (om ${Math.round(s / 60)} min)`
})
const canLogin = computed(() => status.value?.tableReady && status.value.credentials.username && status.value.credentials.password && (status.value.loginMode === 'http' || status.value.playwrightAvailable))
const loginHint = computed(() => {
  const s = status.value
  if (!s) return ''
  if (!s.tableReady) return 'Kör migration 0050 i Supabase först.'
  if (!s.credentials.username || !s.credentials.password) return 'YABIE_USERNAME / YABIE_PASSWORD är inte satta i miljön.'
  if (s.loginMode === 'browser' && s.serverless) return 'Webbläsarläget (reserv) kan inte köras serverless. Ta bort YABIE_LOGIN_MODE=browser för att använda HTTP-inloggningen.'
  if (s.loginMode === 'browser' && !s.playwrightAvailable) return 'Webbläsarläget kräver Playwright: kör "npm install" och "npx playwright install chromium".'
  return ''
})
</script>

<template>
  <div class="p2-mt">
    <header class="p2-head">
      <div class="p2-head-text">
        <span class="p2-eyebrow">Test – ingen färdig funktion</span>
        <h1 class="p2-h1">MEMBERSHIP <span class="p2-testbadge">TEST</span></h1>
      </div>
    </header>

    <p class="p2-banner" role="note">
      Det här är ett test. Det bygger på Yabies <strong>inofficiella</strong> API (samma som Backstage använder) och kan sluta fungera utan förvarning.
      Allt körs på servern, bara läsning mot Yabie, och ingen XP sparas – den räknas ut här och nu.
    </p>

    <p v-if="statusError" class="p2-banner p2-banner--error" role="alert">Kunde inte läsa anslutningsstatus.</p>
    <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}</p>

    <section v-if="status" class="p2-card p2-card--pad" aria-label="Anslutning till Yabie">
      <div style="display: flex; flex-wrap: wrap; gap: 12px; justify-content: space-between; align-items: center">
        <h2 class="p2-h2">Anslutning <span class="p2-chip" :class="status.connected ? 'p2-chip--ok' : 'p2-chip--warn'" style="margin-left: 8px">{{ status.connected ? 'Inloggad' : 'Utloggad' }}</span></h2>
        <div style="display: flex; gap: 8px; flex-wrap: wrap">
          <button type="button" class="p2-btn p2-btn--primary" :disabled="!!busy || !canLogin" @click="login">{{ busy === 'login' ? 'Loggar in…' : 'Logga in mot Yabie' }}</button>
          <button v-if="status.connected" type="button" class="p2-btn" :disabled="!!busy" @click="logout">Koppla från</button>
        </div>
      </div>
      <p v-if="loginHint" class="p2-note">{{ loginHint }}</p>

      <dl class="p2-kv">
        <div><dt>Token går ut</dt><dd>{{ expiry }}</dd></div>
        <div><dt>Förnyas automatiskt</dt><dd>{{ status.hasRefreshToken ? 'Ja (refresh token finns)' : 'Nej' }}</dd></div>
        <div><dt>Senaste lyckade hämtning</dt><dd>{{ dt(status.lastFetchAt) }}</dd></div>
        <div><dt>Senaste inloggning</dt><dd>{{ dt(status.lastLoginAt) }}</dd></div>
        <div><dt>Senaste förnyelse</dt><dd>{{ dt(status.lastRefreshAt) }}</dd></div>
        <div><dt>Inloggningssteg</dt><dd>{{ status.loginMeta.steps ? `${status.loginMeta.steps} steg` : '–' }}{{ status.loginMeta.via ? ` · ${status.loginMeta.via === 'http' ? 'HTTP' : 'webbläsare'}` : '' }}</dd></div>
        <div><dt>Tvåfaktor sedd</dt><dd>{{ status.loginMeta.twoFactorSeen === undefined ? '–' : status.loginMeta.twoFactorSeen ? 'Ja' : 'Nej' }}</dd></div>
        <div><dt>Refresh-livslängd (från Yabie)</dt><dd>{{ status.loginMeta.tokenResponse?.refresh_expires_in ?? status.loginMeta.refreshResponse?.refresh_expires_in ?? status.loginMeta.tokenResponse?.refresh_token_expires_in ?? 'ej angiven' }}</dd></div>
      </dl>
      <p v-if="status.lastError" class="p2-banner p2-banner--error" role="alert">Senaste fel: {{ status.lastError }}</p>
    </section>

    <section class="p2-card p2-card--pad" aria-label="Hämta ordrar">
      <h2 class="p2-h2">Hämta ordrar</h2>
      <div style="display: flex; flex-wrap: wrap; gap: 12px; align-items: end">
        <div class="p2-field"><label class="p2-label" for="d">Datum</label><input id="d" v-model="date" type="date" class="p2-input" style="min-height: 46px; width: 200px"></div>
        <button type="button" class="p2-btn p2-btn--primary" :disabled="!!busy || !status?.tableReady" @click="fetchOrders">{{ busy === 'fetch' ? 'Hämtar…' : 'Hämta' }}</button>
      </div>
    </section>

    <template v-if="result">
      <section class="p2-sum" aria-label="Sammanfattning">
        <div class="p2-card p2-sumc"><span class="p2-note">Ordrar</span><span class="p2-sumv">{{ result.summary.count }}</span></div>
        <div class="p2-card p2-sumc"><span class="p2-note">Omsättning (ger XP)</span><span class="p2-sumv">{{ kr(result.summary.revenueSek) }}</span><span class="p2-note">alla ordrar: {{ kr(result.summary.totalSekAll) }}</span></div>
        <div class="p2-card p2-sumc"><span class="p2-note">Total XP</span><span class="p2-sumv">{{ result.summary.xp }}</span></div>
        <div class="p2-card p2-sumc"><span class="p2-note">Med / utan medlem</span><span class="p2-sumv">{{ result.summary.withMember }} / {{ result.summary.withoutMember }}</span></div>
      </section>

      <section class="p2-card" aria-label="State-värden">
        <div class="p2-card-head"><h2 class="p2-h2">State-värden som förekommer</h2><span class="p2-note">Typ: {{ result.types.join(', ') || '–' }}</span></div>
        <div v-for="s in result.states" :key="s.state" class="p2-strow">
          <span class="p2-mono" style="font-weight: 600">{{ s.state }}</span>
          <span class="p2-note">{{ s.count }} st · {{ kr(s.totalSek) }}</span>
          <span class="p2-chip" :class="s.gives ? 'p2-chip--ok' : 'p2-chip--warn'" style="margin-left: auto">{{ s.gives ? 'Ger XP' : 'Ger ingen XP' }}</span>
        </div>
        <p v-if="!result.states.length" class="p2-empty">Inga ordrar den dagen.</p>
        <div v-if="result.customerShape" class="p2-card-foot">
          Kundobjektets struktur (bara typer): <code class="p2-mono">{{ JSON.stringify(result.customerShape) }}</code>
        </div>
      </section>

      <section class="p2-card p2-table-scroll" aria-label="Ordrar">
        <div style="min-width: 720px">
          <div class="p2-orow p2-ohead"><span>Ordernr</span><span>Tid</span><span style="text-align: right">Belopp</span><span>State</span><span>Medlem</span><span style="text-align: right">XP</span></div>
          <div v-for="o in result.orders" :key="o.yabieId" class="p2-orow" :title="o.xpReason">
            <span class="p2-mono">{{ o.orderNumber }}</span>
            <span class="p2-mono">{{ time(o.createdAt) }}</span>
            <span class="p2-mono" style="text-align: right">{{ kr(o.totalSek) }}</span>
            <span><span class="p2-chip" :class="o.gives ? 'p2-chip--ok' : 'p2-chip--warn'">{{ o.state || '–' }}</span></span>
            <span :class="{ 'p2-mute': !o.member }">{{ o.member ?? '–' }}<span v-if="!o.member" class="p2-note"> Ingen medlem kopplad</span></span>
            <span class="p2-mono" style="text-align: right; font-weight: 600">{{ o.xp }}</span>
          </div>
          <p v-if="!result.orders.length" class="p2-empty">Inga ordrar den dagen.</p>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.p2-mt { display: flex; flex-direction: column; gap: 20px; }
.p2-testbadge { font-family: var(--p2-mono); font-size: 14px; letter-spacing: 0.08em; background: #fde68a; color: #78350f; border-radius: 8px; padding: 3px 10px; vertical-align: middle; margin-left: 8px; }
.p2-kv { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px 24px; margin: 0; }
.p2-kv div { display: flex; flex-direction: column; gap: 2px; }
.p2-kv dt { font-size: 12px; color: var(--p2-mute); }
.p2-kv dd { margin: 0; font-size: 15px; font-weight: 500; }
.p2-sum { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
.p2-sumc { padding: 16px 20px; display: flex; flex-direction: column; gap: 4px; }
.p2-sumv { font-size: 30px; font-weight: 600; line-height: 1.1; }
.p2-strow { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; padding: 12px 22px; border-bottom: 1px solid var(--p2-line-soft); }
.p2-orow { display: grid; grid-template-columns: 110px 70px 120px 140px minmax(0, 1fr) 70px; gap: 14px; align-items: center; padding: 10px 20px; border-bottom: 1px solid var(--p2-line-soft); }
.p2-ohead { font-size: 12px; color: var(--p2-mute); text-transform: uppercase; letter-spacing: 0.06em; background: var(--p2-side); border-bottom: 1px solid var(--p2-line); }
</style>
