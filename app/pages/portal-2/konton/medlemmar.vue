<script setup lang="ts">
// Medlemmar: sök på namn, e-post eller telefon, se level och spel, lägg in e-post så att en medlem kan logga in,
// justera XP, slå ihop dubbletter och starta ett konto åt en kund.
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Medlemmar' })

type Row = { id: string, name: string, email: string | null, phone: string | null, status: string, linked: boolean, tier: string | null, expiryDate: string | null, activeMember: boolean, level: number | null, levelXp: number | null }
type Detail = {
  member: { id: string, firstName: string, lastName: string, email: string | null, phone: string | null, birthYear: number | null, status: string, linked: boolean, consentAt: string | null, marketingOptIn: boolean, tier: string | null, expiryDate: string | null, activeMember: boolean, createdAt: string }
  level: { level: number, levelXp: number, skillsXp: number } | null
  skills: { id: string, name: string, xp: number, level: number }[]
  achievements: { id: string, name: string, source: string, awardedAt: string }[]
  history: { id: string, skillId: string | null, source: string, xp: number, note: string | null, createdBy: string | null, createdAt: string }[]
  purchases: { count: number, totalKr: number }
  bookings: number
}
type Credit = {
  migrated: boolean
  account: { id: string, balanceKr: number, customerName: string } | null
  history: { id: string, amountKr: number, note: string | null, kind: string, createdBy: string | null, createdAt: string }[]
  codes: { id: string, code: string, amountKr: number, status: string, expiresAt: string, createdAt: string }[]
  unlinkedAccounts: { id: string, name: string, balanceKr: number }[]
}
type Side = { id: string, name: string, email: string | null, phone: string | null, tier: string | null, expiryDate: string | null, linked: boolean, counts: Record<string, number> }

const { canEditMembers, canViewStoreCredit, canEditStoreCredit } = usePermissions()
const shopUrl = String(useRuntimeConfig().public.shopUrl || 'https://butiklyktan.se').replace(/\/$/, '')

const q = ref('')
const filter = ref('')
const { data, error, refresh } = await useFetch<{ total: number, members: Row[] }>('/api/portal2/konton/members', { query: { q, filter }, watch: [q, filter], key: 'p2-members' })
const rows = computed(() => data.value?.members ?? [])

const selId = ref<string | null>(null)
const detail = ref<Detail | null>(null)
const busy = ref(false)
const errorText = ref('')
const notice = ref('')
const run = async (fn: () => Promise<void>, fallback: string) => {
  busy.value = true; errorText.value = ''
  try { await fn() } catch (err: any) { errorText.value = err?.data?.statusMessage || fallback } finally { busy.value = false }
}

const credit = ref<Credit | null>(null)
const load = async (id: string) => {
  detail.value = await $fetch<Detail>(`/api/portal2/konton/members/${id}`)
  credit.value = null
  if (canViewStoreCredit.value) { try { credit.value = await $fetch<Credit>(`/api/portal2/konton/members/${id}/credit`) } catch { credit.value = null } }
}
const select = async (id: string) => { selId.value = id; notice.value = ''; await run(() => load(id), 'Kunde inte hämta medlemmen.') }
const reload = async () => { await refresh(); if (selId.value) await load(selId.value) }

const FILTERS = [{ id: '', label: 'Alla' }, { id: 'members', label: 'Aktiva medlemmar' }, { id: 'noemail', label: 'Saknar e-post' }, { id: 'nolink', label: 'Inget konto än' }, { id: 'pending', label: 'Väntande' }]
const TIER = { stort: 'Stort', litet: 'Litet' } as Record<string, string>
const fmt = (n: number) => n.toLocaleString('sv-SE')
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Stockholm' }) : '–')
const when = (iso: string) => new Date(iso).toLocaleString('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' })
const SOURCE = { webb: 'Webb', kassa: 'Kassa', event: 'Event', bonus: 'Bonus', retur: 'Retur', achievement: 'Achievement' } as Record<string, string>
const skillName = (id: string | null) => (id ? detail.value?.skills.find((s) => s.id === id)?.name ?? id : 'Level')
const memberName = (d: Detail['member']) => `${d.firstName} ${d.lastName}`.trim() || d.email || 'Namnlös'
const inviteUrl = computed(() => (detail.value?.member.email ? `${shopUrl}/logga-in?epost=${encodeURIComponent(detail.value.member.email)}` : ''))
const mailto = computed(() => {
  const m = detail.value?.member
  if (!m?.email) return ''
  const body = `Hej ${m.firstName || ''}!\n\nDu har ett konto hos Butik Lyktan där du samlar XP och har ditt medlemskort. Logga in här (du får en kod till din e-post, inget lösenord):\n${inviteUrl.value}\n\nVälkommen!`
  return `mailto:${m.email}?subject=${encodeURIComponent('Ditt konto hos Butik Lyktan')}&body=${encodeURIComponent(body)}`
})
const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); notice.value = 'Länken är kopierad.' } catch { errorText.value = 'Kunde inte kopiera.' } }

// --- Ändra uppgifter -----------------------------------------------------------------------
const edit = reactive({ open: false, firstName: '', lastName: '', email: '', phone: '', error: '', conflictId: '' })
const openEdit = () => { const m = detail.value!.member; Object.assign(edit, { open: true, firstName: m.firstName, lastName: m.lastName, email: m.email ?? '', phone: m.phone ?? '', error: '', conflictId: '' }) }
const saveEdit = () => run(async () => {
  edit.error = ''; edit.conflictId = ''
  try {
    await $fetch(`/api/portal2/konton/members/${selId.value}`, { method: 'PATCH', body: { firstName: edit.firstName, lastName: edit.lastName, email: edit.email, phone: edit.phone } })
    edit.open = false
    notice.value = 'Uppgifterna är sparade.'
    await reload()
  } catch (err: any) { edit.error = err?.data?.statusMessage || 'Kunde inte spara.'; edit.conflictId = err?.data?.data?.memberId ?? '' }
}, 'Kunde inte spara.')
const openConflict = async () => { const id = edit.conflictId; edit.open = false; await select(id) }

// --- Justera XP ----------------------------------------------------------------------------
const xp = reactive({ open: false, amount: '' as number | string, skillId: '', note: '', error: '' })
const openXp = () => Object.assign(xp, { open: true, amount: '', skillId: '', note: '', error: '' })
const saveXp = () => run(async () => {
  xp.error = ''
  try {
    await $fetch(`/api/portal2/konton/members/${selId.value}/xp`, { method: 'POST', body: { amount: Number(xp.amount), skillId: xp.skillId, note: xp.note } })
    xp.open = false
    notice.value = 'XP:n är justerad.'
    await reload()
  } catch (err: any) { xp.error = err?.data?.statusMessage || 'Kunde inte spara.' }
}, 'Kunde inte spara.')

// --- Store credit --------------------------------------------------------------------------
const CODE_STATUS = { creating: 'Skapas', active: 'Aktiv', used: 'Använd', cancelled: 'Avbruten', expired: 'Utgången' } as Record<string, string>
const kr = (n: number) => `${n.toLocaleString('sv-SE', { maximumFractionDigits: 2 })} kr`
const adj = reactive({ open: false, deltaKr: '' as number | string, note: '', error: '' })
const openAdj = () => Object.assign(adj, { open: true, deltaKr: '', note: '', error: '' })
const saveAdj = () => run(async () => {
  adj.error = ''
  try {
    await $fetch(`/api/portal2/konton/members/${selId.value}/credit`, { method: 'POST', body: { deltaKr: adj.deltaKr, note: adj.note } })
    adj.open = false
    notice.value = 'Saldot är uppdaterat.'
    await load(selId.value!)
  } catch (err: any) { adj.error = err?.data?.statusMessage || 'Kunde inte spara.' }
}, 'Kunde inte spara.')
const link = reactive({ open: false, accountId: '', error: '' })
const openLink = () => Object.assign(link, { open: true, accountId: '', error: '' })
const saveLink = () => run(async () => {
  link.error = ''
  try {
    await $fetch(`/api/portal2/konton/members/${selId.value}/credit/link`, { method: 'POST', body: { accountId: link.accountId } })
    link.open = false
    notice.value = 'Saldot är kopplat till medlemmen.'
    await load(selId.value!)
  } catch (err: any) { link.error = err?.data?.statusMessage || 'Kunde inte koppla.' }
}, 'Kunde inte koppla.')
const cancelCode = (c: Credit['codes'][number]) => run(async () => {
  if (!window.confirm(`Avbryta koden ${c.code} (${kr(c.amountKr)})? Beloppet återförs till saldot om koden inte hunnit användas.`)) return
  const r = await $fetch<{ status: string, refunded: boolean }>(`/api/portal2/konton/members/${selId.value}/credit/codes/${c.id}/cancel`, { method: 'POST' })
  notice.value = r.refunded ? 'Koden är avbruten och beloppet återfört.' : 'Koden hade redan använts, så inget återfördes.'
  await load(selId.value!)
}, 'Kunde inte avbryta koden.')

// --- Slå ihop ------------------------------------------------------------------------------
const merge = reactive({ open: false, q: '', sourceId: '', preview: null as null | { source: Side, target: Side, blocked: string | null }, error: '' })
const all = ref<{ id: string, first_name: string, last_name: string, email: string | null, phone: string | null }[]>([])
onMounted(async () => { try { all.value = (await $fetch<{ members: typeof all.value }>('/api/members')).members } catch { all.value = [] } })
const label = (m: (typeof all.value)[number]) => `${`${m.first_name} ${m.last_name}`.trim() || '(namnlös)'}${m.email ? ` · ${m.email}` : ''}${m.phone ? ` · ${m.phone}` : ''}`
const candidates = computed(() => {
  const s = merge.q.trim().toLowerCase()
  if (s.length < 2) return []
  return all.value.filter((m) => m.id !== selId.value && label(m).toLowerCase().includes(s)).slice(0, 8)
})
const openMerge = () => Object.assign(merge, { open: true, q: '', sourceId: '', preview: null, error: '' })
const pickSource = async (id: string) => {
  merge.sourceId = id; merge.error = ''
  try { merge.preview = await $fetch(`/api/portal2/konton/members/${selId.value}/merge`, { query: { sourceId: id } }) } catch (err: any) { merge.error = err?.data?.statusMessage || 'Kunde inte hämta förhandsvisningen.' }
}
const doMerge = () => run(async () => {
  merge.error = ''
  try {
    await $fetch(`/api/portal2/konton/members/${selId.value}/merge`, { method: 'POST', body: { sourceId: merge.sourceId } })
    merge.open = false
    notice.value = 'Medlemmarna är ihopslagna.'
    all.value = all.value.filter((m) => m.id !== merge.sourceId)
    await reload()
  } catch (err: any) { merge.error = err?.data?.statusMessage || 'Kunde inte slå ihop.' }
}, 'Kunde inte slå ihop.')

// --- Starta konto --------------------------------------------------------------------------
const start = reactive({ open: false, firstName: '', lastName: '', email: '', phone: '', error: '', conflictId: '', inviteUrl: '' })
const openStart = () => Object.assign(start, { open: true, firstName: '', lastName: '', email: '', phone: '', error: '', conflictId: '', inviteUrl: '' })
const saveStart = () => run(async () => {
  start.error = ''; start.conflictId = ''
  try {
    const res = await $fetch<{ id: string, inviteUrl: string }>('/api/portal2/konton/members', { method: 'POST', body: { firstName: start.firstName, lastName: start.lastName, email: start.email, phone: start.phone } })
    start.inviteUrl = res.inviteUrl
    await refresh()
    selId.value = res.id
    await load(res.id)
  } catch (err: any) { start.error = err?.data?.statusMessage || 'Kunde inte skapa kontot.'; start.conflictId = err?.data?.data?.memberId ?? '' }
}, 'Kunde inte skapa kontot.')
const openStartConflict = async () => { const id = start.conflictId; start.open = false; await select(id) }
</script>

<template>
  <div class="p2-mem">
    <header class="p2-head">
      <div class="p2-head-text">
        <span class="p2-eyebrow">Konton</span>
        <h1 class="p2-h1">Medlemmar</h1>
      </div>
      <button type="button" class="p2-btn p2-btn--primary p2-btn--pill" :disabled="!canEditMembers" @click="openStart">+ Starta konto</button>
    </header>

    <p v-if="error" class="p2-banner p2-banner--error" role="alert">Kunde inte hämta medlemmarna.</p>
    <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}</p>
    <p v-if="notice" class="p2-banner" role="status">{{ notice }}</p>

    <div class="p2-split">
      <aside style="flex: 1 1 230px; max-width: 320px; display: flex; flex-direction: column; gap: 10px; min-width: 0">
        <input v-model="q" class="p2-input" style="min-height: 46px" placeholder="Sök namn, e-post eller telefon" aria-label="Sök medlem" autocomplete="off">
        <div style="display: flex; flex-wrap: wrap; gap: 6px">
          <button v-for="f in FILTERS" :key="f.id" type="button" class="p2-fchip" :class="{ 'is-on': filter === f.id }" @click="filter = f.id">{{ f.label }}</button>
        </div>
        <p class="p2-note">{{ data ? `${fmt(data.total)} medlemmar${data.total > rows.length ? ` (visar ${rows.length})` : ''}` : 'Hämtar…' }}</p>
        <button v-for="m in rows" :key="m.id" type="button" class="p2-lcard" :class="{ 'is-on': selId === m.id }" @click="select(m.id)">
          <span style="display: flex; justify-content: space-between; gap: 8px; align-items: baseline"><span style="font-weight: 600; font-size: 15px">{{ m.name || m.email || 'Namnlös' }}</span><span v-if="m.level !== null" class="p2-chip">Lv {{ m.level }}</span></span>
          <span class="p2-note" style="overflow-wrap: anywhere">{{ m.email || 'Saknar e-post' }}{{ m.phone ? ` · ${m.phone}` : '' }}</span>
          <span style="display: flex; flex-wrap: wrap; gap: 4px">
            <span v-if="m.activeMember" class="p2-chip p2-chip--ok">{{ TIER[m.tier ?? ''] }} medlem</span>
            <span class="p2-chip" :class="m.linked ? 'p2-chip--ok' : 'p2-chip--warn'">{{ m.linked ? 'Har konto' : 'Inget konto än' }}</span>
            <span v-if="m.status === 'pending'" class="p2-chip p2-chip--warn">Väntande</span>
          </span>
        </button>
        <p v-if="data && !rows.length" class="p2-card p2-empty">Ingen träff.</p>
      </aside>

      <section v-if="detail" class="p2-card p2-card--pad" style="flex: 3 1 400px; gap: 18px" aria-label="Vald medlem">
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; align-items: flex-start">
          <div style="display: flex; flex-direction: column; gap: 6px; min-width: 0">
            <h2 style="font-size: 24px; font-weight: 600">{{ memberName(detail.member) }}</h2>
            <div style="display: flex; flex-wrap: wrap; gap: 6px">
              <span v-if="detail.member.activeMember" class="p2-chip p2-chip--ok">{{ TIER[detail.member.tier ?? ''] }} medlem till {{ date(detail.member.expiryDate) }}</span>
              <span v-else-if="detail.member.tier" class="p2-chip p2-chip--warn">Medlemskapet gick ut {{ date(detail.member.expiryDate) }}</span>
              <span v-else class="p2-chip">Inget medlemskap</span>
              <span class="p2-chip" :class="detail.member.linked ? 'p2-chip--ok' : 'p2-chip--warn'">{{ detail.member.linked ? 'Har konto' : 'Inget konto än' }}</span>
              <span v-if="detail.member.status === 'pending'" class="p2-chip p2-chip--warn">Väntande</span>
            </div>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap">
            <button type="button" class="p2-btn p2-btn--sm" :disabled="busy || !canEditMembers" @click="openEdit">Ändra uppgifter</button>
            <NuxtLink :to="`/portal-2/konton/kassakop?medlem=${detail.member.id}`" class="p2-btn p2-btn--sm p2-btn--primary" :aria-disabled="!canEditMembers">Lägg till köp i butik</NuxtLink>
            <button type="button" class="p2-btn p2-btn--sm" :disabled="busy || !canEditMembers" @click="openXp">Justera XP</button>
            <button type="button" class="p2-btn p2-btn--sm" :disabled="busy || !canEditMembers" @click="openMerge">Slå ihop…</button>
          </div>
        </div>

        <div class="p2-grid">
          <div class="p2-st"><span class="p2-note">E-post (inloggning)</span><span style="overflow-wrap: anywhere; font-weight: 600">{{ detail.member.email || 'Saknas' }}</span></div>
          <div class="p2-st"><span class="p2-note">Telefon</span><span style="font-weight: 600">{{ detail.member.phone || 'Saknas' }}</span></div>
          <div class="p2-st"><span class="p2-note">Skapad</span><span style="font-weight: 600">{{ date(detail.member.createdAt) }}</span></div>
          <div class="p2-st"><span class="p2-note">Köp registrerade</span><span style="font-weight: 600">{{ detail.purchases.count }} rader · {{ fmt(detail.purchases.totalKr) }} kr</span></div>
          <div class="p2-st"><span class="p2-note">Bokningar</span><span style="font-weight: 600">{{ detail.bookings }}</span></div>
          <div class="p2-st"><span class="p2-note">Samtycke</span><span style="font-weight: 600">{{ detail.member.consentAt ? date(detail.member.consentAt) : 'Inte godkänt än' }}</span></div>
        </div>

        <div v-if="!detail.member.linked" class="p2-hint">
          <strong>{{ detail.member.email ? 'Kunden har inte loggat in än.' : 'Medlemmen saknar e-post och kan inte logga in.' }}</strong>
          <span v-if="detail.member.email">Skicka länken så loggar hen in med en kod som mejlas, och då kopplas kontot och XP:n hit.</span>
          <span v-else>Lägg in en e-postadress under "Ändra uppgifter", så kan hen logga in och få sina XP.</span>
          <div v-if="detail.member.email" style="display: flex; gap: 8px; flex-wrap: wrap">
            <a :href="mailto" class="p2-btn p2-btn--sm">Mejla inbjudan</a>
            <button type="button" class="p2-btn p2-btn--sm" @click="copy(inviteUrl)">Kopiera länk</button>
          </div>
        </div>

        <div class="p2-grid">
          <div class="p2-st"><span class="p2-note">Level (från köp)</span><span class="p2-stv">{{ detail.level?.level ?? '–' }}</span><span class="p2-note">{{ fmt(detail.level?.levelXp ?? 0) }} XP</span></div>
          <div class="p2-st"><span class="p2-note">XP i spel (från event)</span><span class="p2-stv">{{ fmt(detail.level?.skillsXp ?? 0) }}</span><span class="p2-note">XP totalt</span></div>
        </div>

        <div v-if="credit?.migrated" class="p2-credit">
          <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px">
            <div style="display: flex; flex-direction: column"><h3 style="font-size: 16px; font-weight: 600">Store credit</h3><span class="p2-note">Medlemmen skapar själv koder av saldot på kontosidan (gäller bara i webbshopen).</span></div>
            <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap">
              <span class="p2-stv">{{ kr(credit.account?.balanceKr ?? 0) }}</span>
              <button type="button" class="p2-btn p2-btn--sm" :disabled="busy || !canEditStoreCredit" @click="openAdj">Justera saldo</button>
              <button v-if="!credit.account && credit.unlinkedAccounts.length" type="button" class="p2-btn p2-btn--sm" :disabled="busy || !canEditStoreCredit" @click="openLink">Koppla befintligt saldo</button>
            </div>
          </div>
          <div v-if="credit.codes.length" style="display: flex; flex-direction: column; gap: 6px">
            <span class="p2-note" style="text-transform: uppercase; letter-spacing: 0.06em; font-size: 12px">Koder</span>
            <div v-for="c in credit.codes" :key="c.id" class="p2-hrow">
              <span class="p2-mono" style="flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere">{{ c.code }}</span>
              <span class="p2-chip" :class="c.status === 'active' ? 'p2-chip--ok' : ''">{{ CODE_STATUS[c.status] ?? c.status }}</span>
              <span class="p2-mono" style="flex: none">{{ kr(c.amountKr) }}</span>
              <span class="p2-note" style="flex: none">{{ c.status === 'active' ? `till ${date(c.expiresAt)}` : date(c.createdAt) }}</span>
              <button v-if="c.status === 'active'" type="button" class="p2-btn p2-btn--sm" :disabled="busy || !canEditStoreCredit" @click="cancelCode(c)">Avbryt</button>
            </div>
          </div>
          <div v-if="credit.history.length" style="display: flex; flex-direction: column; gap: 4px">
            <span class="p2-note" style="text-transform: uppercase; letter-spacing: 0.06em; font-size: 12px">Historik</span>
            <div v-for="t in credit.history.slice(0, 10)" :key="t.id" class="p2-hrow">
              <span style="flex: 1 1 auto; min-width: 0">{{ t.note || (t.kind === 'manual' ? 'Justering' : t.kind) }}<span class="p2-note"> · {{ t.createdBy || '' }} · {{ when(t.createdAt) }}</span></span>
              <span class="p2-mono" :style="{ color: t.amountKr < 0 ? 'var(--p2-danger)' : 'var(--p2-ok)', flex: 'none' }">{{ t.amountKr > 0 ? '+' : '−' }}{{ kr(Math.abs(t.amountKr)) }}</span>
            </div>
          </div>
        </div>

        <div style="display: flex; flex-direction: column; gap: 6px">
          <h3 style="font-size: 16px; font-weight: 600">Spel</h3>
          <div class="p2-skills">
            <div v-for="s in detail.skills" :key="s.id" class="p2-skill"><span style="font-weight: 600">{{ s.name }}</span><span class="p2-mono">Lv {{ s.level }} · {{ fmt(s.xp) }} XP</span></div>
          </div>
        </div>

        <div style="display: flex; flex-direction: column; gap: 6px">
          <h3 style="font-size: 16px; font-weight: 600">Achievements ({{ detail.achievements.length }})</h3>
          <div style="display: flex; flex-wrap: wrap; gap: 6px">
            <span v-for="a in detail.achievements" :key="a.id" class="p2-chip p2-chip--ok" :title="`${SOURCE[a.source] ?? a.source} · ${date(a.awardedAt)}`">{{ a.name }}</span>
            <span v-if="!detail.achievements.length" class="p2-note">Inga än.</span>
          </div>
        </div>

        <div style="display: flex; flex-direction: column; gap: 6px">
          <h3 style="font-size: 16px; font-weight: 600">Senaste XP</h3>
          <div v-for="h in detail.history" :key="h.id" class="p2-hrow">
            <span class="p2-chip" style="flex: none">{{ SOURCE[h.source] ?? h.source }}</span>
            <span style="flex: 1 1 auto; min-width: 0">{{ h.note || '–' }}<span class="p2-note"> · {{ skillName(h.skillId) }}{{ h.createdBy ? ` · ${h.createdBy}` : '' }} · {{ when(h.createdAt) }}</span></span>
            <span class="p2-mono" :style="{ color: h.xp < 0 ? 'var(--p2-danger)' : 'var(--p2-ok)', flex: 'none' }">{{ h.xp > 0 ? '+' : '−' }}{{ fmt(Math.abs(h.xp)) }}</span>
          </div>
          <p v-if="!detail.history.length" class="p2-note">Ingen XP än.</p>
        </div>
      </section>
      <section v-else class="p2-card p2-empty" style="flex: 3 1 400px">Välj en medlem i listan.</section>
    </div>

    <!-- Ändra uppgifter -->
    <dialog v-if="edit.open" open class="p2-dlg" aria-label="Ändra uppgifter">
      <div class="p2-dlg-box">
        <h2 class="p2-h2">Ändra uppgifter</h2>
        <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px">
          <div class="p2-field"><label class="p2-label" for="ef">Förnamn</label><input id="ef" v-model="edit.firstName" class="p2-input" style="min-height: 44px"></div>
          <div class="p2-field"><label class="p2-label" for="el">Efternamn</label><input id="el" v-model="edit.lastName" class="p2-input" style="min-height: 44px"></div>
        </div>
        <div class="p2-field"><label class="p2-label" for="ee">E-post (kundens inloggning)</label><input id="ee" v-model="edit.email" type="email" class="p2-input" style="min-height: 44px"></div>
        <div class="p2-field"><label class="p2-label" for="ep">Telefon</label><input id="ep" v-model="edit.phone" type="tel" class="p2-input" style="min-height: 44px"></div>
        <div v-if="edit.error" class="p2-banner p2-banner--error" role="alert">{{ edit.error }}<button v-if="edit.conflictId" type="button" class="p2-linkbtn" @click="openConflict">Öppna den medlemmen</button></div>
        <div style="display: flex; gap: 8px; justify-content: flex-end">
          <button type="button" class="p2-btn p2-btn--sm" @click="edit.open = false">Avbryt</button>
          <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="busy || !edit.firstName.trim() || !edit.lastName.trim()" @click="saveEdit">{{ busy ? 'Sparar…' : 'Spara' }}</button>
        </div>
      </div>
    </dialog>

    <!-- Justera XP -->
    <dialog v-if="xp.open && detail" open class="p2-dlg" aria-label="Justera XP">
      <div class="p2-dlg-box">
        <h2 class="p2-h2">Justera XP · {{ memberName(detail.member) }}</h2>
        <p class="p2-note">Plus eller minus, till kontots level eller ett spel. Det loggas med ditt namn och anteckningen. Köp i butiken registrerar du under Registrera kassaköp, och event under Event-XP.</p>
        <div style="display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 10px">
          <div class="p2-field"><label class="p2-label" for="xa">XP (± antal)</label><input id="xa" v-model="xp.amount" type="number" class="p2-input p2-input--mono" style="min-height: 44px" placeholder="t.ex. -50"></div>
          <div class="p2-field"><label class="p2-label" for="xs">Gäller</label><select id="xs" v-model="xp.skillId" class="p2-input" style="min-height: 44px"><option value="">Kontots level</option><option v-for="s in detail.skills" :key="s.id" :value="s.id">{{ s.name }} (spel)</option></select></div>
        </div>
        <div class="p2-field"><label class="p2-label" for="xn">Varför?</label><input id="xn" v-model="xp.note" class="p2-input" style="min-height: 44px" maxlength="120" placeholder="t.ex. Felregistrerat köp"></div>
        <p v-if="xp.error" class="p2-banner p2-banner--error" role="alert">{{ xp.error }}</p>
        <div style="display: flex; gap: 8px; justify-content: flex-end">
          <button type="button" class="p2-btn p2-btn--sm" @click="xp.open = false">Avbryt</button>
          <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="busy || !Number(xp.amount) || xp.note.trim().length < 3" @click="saveXp">{{ busy ? 'Sparar…' : 'Spara' }}</button>
        </div>
      </div>
    </dialog>

    <!-- Store credit: justera -->
    <dialog v-if="adj.open && detail" open class="p2-dlg" aria-label="Justera store credit">
      <div class="p2-dlg-box">
        <h2 class="p2-h2">Store credit · {{ memberName(detail.member) }}</h2>
        <p class="p2-note">Plus lägger till saldo, minus drar av. Saldot kan inte gå under 0. Allt loggas med ditt namn.</p>
        <div class="p2-field"><label class="p2-label" for="cd">Belopp (± kr)</label><input id="cd" v-model="adj.deltaKr" inputmode="decimal" class="p2-input p2-input--mono" style="min-height: 44px; width: 160px" placeholder="t.ex. 200 eller -50"></div>
        <div class="p2-field"><label class="p2-label" for="cn">Varför?</label><input id="cn" v-model="adj.note" class="p2-input" style="min-height: 44px" maxlength="120" placeholder="t.ex. Vinst i turneringen"></div>
        <p v-if="adj.error" class="p2-banner p2-banner--error" role="alert">{{ adj.error }}</p>
        <div style="display: flex; gap: 8px; justify-content: flex-end">
          <button type="button" class="p2-btn p2-btn--sm" @click="adj.open = false">Avbryt</button>
          <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="busy || !Number(String(adj.deltaKr).replace(',', '.')) || adj.note.trim().length < 3" @click="saveAdj">{{ busy ? 'Sparar…' : 'Spara' }}</button>
        </div>
      </div>
    </dialog>

    <!-- Store credit: koppla befintligt saldo -->
    <dialog v-if="link.open && credit && detail" open class="p2-dlg" aria-label="Koppla saldo">
      <div class="p2-dlg-box">
        <h2 class="p2-h2">Koppla saldo till {{ memberName(detail.member) }}</h2>
        <p class="p2-note">De här saldona finns i den gamla kassaboken och är bara knutna till ett namn. Välj det som hör till medlemmen.</p>
        <select v-model="link.accountId" class="p2-input" style="min-height: 46px" aria-label="Saldo"><option value="">Välj saldo…</option><option v-for="a in credit.unlinkedAccounts" :key="a.id" :value="a.id">{{ a.name }} · {{ kr(a.balanceKr) }}</option></select>
        <p v-if="link.error" class="p2-banner p2-banner--error" role="alert">{{ link.error }}</p>
        <div style="display: flex; gap: 8px; justify-content: flex-end">
          <button type="button" class="p2-btn p2-btn--sm" @click="link.open = false">Avbryt</button>
          <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="busy || !link.accountId" @click="saveLink">{{ busy ? 'Kopplar…' : 'Koppla' }}</button>
        </div>
      </div>
    </dialog>

    <!-- Slå ihop -->
    <dialog v-if="merge.open && detail" open class="p2-dlg" aria-label="Slå ihop medlemmar">
      <div class="p2-dlg-box" style="width: min(620px, 100%)">
        <h2 class="p2-h2">Slå ihop med {{ memberName(detail.member) }}</h2>
        <p class="p2-note">Välj raden som ska försvinna. Allt den äger (XP, achievements, köp, bokningar, förnyelser) flyttas hit. Den här radens uppgifter och QR-kod behålls, och medlemskapet tas från den av raderna som gäller längst.</p>
        <template v-if="!merge.preview">
          <input v-model="merge.q" class="p2-input" style="min-height: 46px" placeholder="Sök raden som ska slås in (namn, e-post eller telefon)" aria-label="Sök medlem att slå ihop" autocomplete="off">
          <div v-if="candidates.length" class="p2-pickList" role="listbox"><button v-for="m in candidates" :key="m.id" type="button" role="option" class="p2-pick" @click="pickSource(m.id)">{{ label(m) }}</button></div>
          <p v-else-if="merge.q.trim().length >= 2" class="p2-note">Ingen träff.</p>
        </template>
        <template v-else>
          <div class="p2-mergegrid">
            <div class="p2-mbox p2-mbox--src"><span class="p2-note">Tas bort</span><strong>{{ merge.preview.source.name }}</strong><span class="p2-note">{{ merge.preview.source.email || 'Saknar e-post' }}{{ merge.preview.source.phone ? ` · ${merge.preview.source.phone}` : '' }}</span><span class="p2-note">{{ merge.preview.source.tier ? `${TIER[merge.preview.source.tier]} till ${date(merge.preview.source.expiryDate)}` : 'Inget medlemskap' }} · {{ merge.preview.source.linked ? 'har konto' : 'inget konto' }}</span><span class="p2-note">Flyttas: {{ merge.preview.source.counts.xp }} XP-rader, {{ merge.preview.source.counts.achievements }} achievements, {{ merge.preview.source.counts.purchases }} köp, {{ merge.preview.source.counts.bookings }} bokningar, {{ merge.preview.source.counts.renewals }} förnyelser</span></div>
            <div class="p2-mbox p2-mbox--tgt"><span class="p2-note">Behålls</span><strong>{{ merge.preview.target.name }}</strong><span class="p2-note">{{ merge.preview.target.email || 'Saknar e-post' }}{{ merge.preview.target.phone ? ` · ${merge.preview.target.phone}` : '' }}</span><span class="p2-note">{{ merge.preview.target.tier ? `${TIER[merge.preview.target.tier]} till ${date(merge.preview.target.expiryDate)}` : 'Inget medlemskap' }} · {{ merge.preview.target.linked ? 'har konto' : 'inget konto' }}</span></div>
          </div>
          <p v-if="merge.preview.blocked" class="p2-banner p2-banner--error" role="alert">{{ merge.preview.blocked }}</p>
          <p class="p2-note">Det går inte att ångra. Identiska poster (till exempel samma event eller achievement på båda) räknas bara en gång.</p>
        </template>
        <p v-if="merge.error" class="p2-banner p2-banner--error" role="alert">{{ merge.error }}</p>
        <div style="display: flex; gap: 8px; justify-content: flex-end">
          <button v-if="merge.preview" type="button" class="p2-btn p2-btn--sm" @click="merge.preview = null">Välj en annan</button>
          <button type="button" class="p2-btn p2-btn--sm" @click="merge.open = false">Avbryt</button>
          <button v-if="merge.preview" type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="busy || !!merge.preview.blocked" @click="doMerge">{{ busy ? 'Slår ihop…' : 'Slå ihop' }}</button>
        </div>
      </div>
    </dialog>

    <!-- Starta konto -->
    <dialog v-if="start.open" open class="p2-dlg" aria-label="Starta konto">
      <div class="p2-dlg-box">
        <template v-if="!start.inviteUrl">
          <h2 class="p2-h2">Starta konto åt en kund</h2>
          <p class="p2-note">Skapar en väntande medlem. XP kan samlas direkt. Kunden loggar in själv med sin e-post och godkänner villkoren, då kopplas kontot automatiskt.</p>
          <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px">
            <div class="p2-field"><label class="p2-label" for="sf">Förnamn</label><input id="sf" v-model="start.firstName" class="p2-input" style="min-height: 44px"></div>
            <div class="p2-field"><label class="p2-label" for="sl">Efternamn</label><input id="sl" v-model="start.lastName" class="p2-input" style="min-height: 44px"></div>
          </div>
          <div class="p2-field"><label class="p2-label" for="se">E-post</label><input id="se" v-model="start.email" type="email" class="p2-input" style="min-height: 44px"></div>
          <div class="p2-field"><label class="p2-label" for="sp">Telefon (valfritt)</label><input id="sp" v-model="start.phone" type="tel" class="p2-input" style="min-height: 44px"></div>
          <div v-if="start.error" class="p2-banner p2-banner--error" role="alert">{{ start.error }}<button v-if="start.conflictId" type="button" class="p2-linkbtn" @click="openStartConflict">Öppna den medlemmen</button></div>
          <div style="display: flex; gap: 8px; justify-content: flex-end">
            <button type="button" class="p2-btn p2-btn--sm" @click="start.open = false">Avbryt</button>
            <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="busy || !start.firstName.trim() || !start.lastName.trim() || !start.email.trim()" @click="saveStart">{{ busy ? 'Skapar…' : 'Skapa' }}</button>
          </div>
        </template>
        <template v-else>
          <h2 class="p2-h2">Kontot är startat</h2>
          <p class="p2-note">Ge kunden den här länken. Hen får en kod till sin e-post och loggar in utan lösenord.</p>
          <input :value="start.inviteUrl" readonly class="p2-input p2-input--mono" style="min-height: 44px; font-size: 13px" aria-label="Inbjudningslänk" @focus="($event.target as HTMLInputElement).select()">
          <div style="display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap">
            <button type="button" class="p2-btn p2-btn--sm" @click="copy(start.inviteUrl)">Kopiera länk</button>
            <a v-if="mailto" :href="mailto" class="p2-btn p2-btn--sm">Mejla inbjudan</a>
            <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" @click="start.open = false">Klar</button>
          </div>
        </template>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.p2-mem { display: flex; flex-direction: column; gap: 20px; }
.p2-lcard { font: inherit; text-align: left; display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border: 2px solid var(--p2-line); border-radius: 14px; background: #fff; color: var(--p2-text); cursor: pointer; }
.p2-lcard.is-on { border-color: var(--p2-accent); }
.p2-fchip { font: inherit; font-size: 13px; font-weight: 600; min-height: 34px; padding: 0 12px; border-radius: 17px; border: 1px solid var(--p2-input); background: #fff; color: var(--p2-text); cursor: pointer; }
.p2-fchip.is-on { background: var(--p2-text); color: #fff; border-color: var(--p2-text); }
.p2-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
.p2-st { padding: 12px 14px; border: 1px solid var(--p2-line); border-radius: 12px; display: flex; flex-direction: column; gap: 2px; }
.p2-stv { font-size: 28px; font-weight: 600; line-height: 1.1; }
.p2-hint { display: flex; flex-direction: column; gap: 8px; padding: 14px 16px; border-radius: 12px; background: var(--p2-warn-bg); font-size: 14px; }
.p2-credit { display: flex; flex-direction: column; gap: 12px; padding: 16px; border: 1px solid var(--p2-line); border-radius: 14px; background: var(--p2-side); }
.p2-skills { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 6px; }
.p2-skill { display: flex; justify-content: space-between; gap: 8px; padding: 8px 12px; border: 1px solid var(--p2-line); border-radius: 10px; font-size: 14px; }
.p2-hrow { display: flex; align-items: baseline; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--p2-line-soft); font-size: 14px; }
.p2-pickList { display: flex; flex-direction: column; border: 1px solid var(--p2-line); border-radius: 10px; overflow: hidden; }
.p2-pick { font: inherit; text-align: left; padding: 12px 14px; background: #fff; border: 0; border-bottom: 1px solid var(--p2-line-soft); cursor: pointer; }
.p2-pick:hover { background: var(--p2-side); }
.p2-mergegrid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
@media (max-width: 640px) { .p2-mergegrid { grid-template-columns: 1fr; } }
.p2-mbox { display: flex; flex-direction: column; gap: 4px; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--p2-line); }
.p2-mbox--src { background: var(--p2-warn-bg); }
.p2-mbox--tgt { background: var(--p2-ok-bg); }
.p2-linkbtn { font: inherit; font-weight: 600; margin-left: 8px; background: none; border: 0; color: var(--p2-accent); text-decoration: underline; cursor: pointer; }
.p2-dlg { position: fixed; inset: 0; z-index: 50; width: 100%; height: 100%; margin: 0; padding: 16px; border: 0; background: rgba(26, 26, 26, 0.45); display: flex; align-items: center; justify-content: center; }
.p2-dlg-box { background: #fff; border-radius: 16px; padding: 24px; width: min(520px, 100%); max-height: 92vh; overflow: auto; display: flex; flex-direction: column; gap: 14px; color: var(--p2-text); }
</style>
