<script setup lang="ts">
// Event-XP: registrera vilka som deltog i ett event och vem som vann. Deltagande ger XP i spelets skill,
// vinnaren får bonus-XP. Anmälda från Shopify kan hämtas in (med e-posten kopplas de till medlemmar).
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Event-XP' })

type Skill = { id: string, name: string, abbr: string, bg: string, fg: string, keywords: string[] }
type Recent = { key: string, title: string, skillId: string, xp: number, createdBy: string | null, at: string, participants: number, winners: number }
type ShopEvent = { id: string, title: string, status: string, dateAndTime: string | null }
type Attendee = { orderId: string, customerName: string | null, email: string | null, checkedIn: boolean }
type Member = { id: string, first_name: string, last_name: string, phone: string | null, email: string | null, qr_token: string | null }

const { canEditMembers } = usePermissions()
const { data, error, refresh } = await useFetch<{ defaults: { participation: number, winner: number }, skills: Skill[], recent: Recent[] }>('/api/portal2/konton/eventxp')
const skills = computed(() => data.value?.skills ?? [])
const recent = computed(() => data.value?.recent ?? [])

const busy = ref(false)
const errorText = ref('')
const notice = ref('')
const run = async (fn: () => Promise<void>, fallback: string) => {
  busy.value = true; errorText.value = ''
  try { await fn() } catch (err: any) { errorText.value = err?.data?.statusMessage || fallback } finally { busy.value = false }
}

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date())
const title = ref('')
const date = ref(today())
const skillId = ref('')
const participationXp = ref<number | string>('')
const winnerXp = ref<number | string>('')
let autoSkill = true

// --- Spelet föreslås utifrån eventets namn ------------------------------------------------------
const suggest = (t: string) => {
  const s = t.toLowerCase()
  let best: { id: string, len: number } | null = null
  for (const sk of skills.value) {
    for (const k of [sk.name, ...sk.keywords].map((x) => x.toLowerCase()).filter((x) => x.length >= 2)) {
      if (s.includes(k) && (!best || k.length > best.len)) best = { id: sk.id, len: k.length }
    }
  }
  return best?.id ?? ''
}
watch(title, (t) => { if (autoSkill) skillId.value = suggest(t) })
const onSkillChange = () => { autoSkill = false }

// --- Välj ett event från Shopify (valfritt) --------------------------------------------------------
const shopEvents = ref<ShopEvent[]>([])
const eventId = ref('')
onMounted(async () => {
  try {
    const res = await $fetch<{ events: ShopEvent[] }>('/api/events')
    shopEvents.value = res.events.sort((a, b) => String(b.dateAndTime ?? '').localeCompare(String(a.dateAndTime ?? '')))
  } catch { shopEvents.value = [] }
  try { members.value = (await $fetch<{ members: Member[] }>('/api/members')).members } catch { errorText.value = 'Kunde inte hämta medlemmar.' }
})
const eventLabel = (e: ShopEvent) => `${e.dateAndTime ? new Date(e.dateAndTime).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', timeZone: 'Europe/Stockholm' }) + ' · ' : ''}${e.title}${e.status === 'ACTIVE' ? '' : ' (utkast)'}`
const pickEvent = () => {
  const e = shopEvents.value.find((x) => x.id === eventId.value)
  attendees.value = []
  if (!e) return
  autoSkill = true
  title.value = e.title
  date.value = e.dateAndTime ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date(e.dateAndTime)) : today()
  skillId.value = suggest(e.title)
}

const attendees = ref<Attendee[]>([])
const loadingAttendees = ref(false)
const loadAttendees = () => run(async () => {
  loadingAttendees.value = true
  try { attendees.value = (await $fetch<{ attendees: Attendee[] }>(`/api/events/${eventId.value}`)).attendees } finally { loadingAttendees.value = false }
}, 'Kunde inte hämta anmälda.')
const memberByEmail = computed(() => new Map(members.value.filter((m) => m.email).map((m) => [m.email!.toLowerCase(), m])))
const matched = computed(() => attendees.value.map((a) => ({ a, m: a.email ? memberByEmail.value.get(a.email.toLowerCase()) ?? null : null })))
const addAttendees = (onlyCheckedIn: boolean) => {
  let n = 0
  for (const { a, m } of matched.value) if (m && (!onlyCheckedIn || a.checkedIn) && add(m)) n++
  notice.value = `${n} ${n === 1 ? 'medlem' : 'medlemmar'} lades till.`
}

// --- Deltagare ----------------------------------------------------------------------------------------
const members = ref<Member[]>([])
const participants = ref<{ member: Member, winner: boolean }[]>([])
const query = ref('')
const nameOf = (m: Member) => `${m.first_name} ${m.last_name}`.trim() || m.email || '(namnlös)'
const digits = (s: string | null) => String(s ?? '').replace(/\D/g, '')
const matches = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (q.length < 2) return []
  const qd = digits(q)
  return members.value.filter((m) => !participants.value.some((p) => p.member.id === m.id) && (nameOf(m).toLowerCase().includes(q) || (m.email ?? '').toLowerCase().includes(q) || (qd.length >= 3 && digits(m.phone).includes(qd)))).slice(0, 8)
})
const add = (m: Member) => {
  if (participants.value.some((p) => p.member.id === m.id)) return false
  participants.value.push({ member: m, winner: false })
  return true
}
const choose = (m: Member) => { add(m); query.value = ''; notice.value = '' }
// Medlemskortets QR (streckkodsläsare eller kameraskanning) lägger till personen direkt.
watch(query, (q) => { const hit = members.value.find((m) => m.qr_token && m.qr_token === q.trim()); if (hit) choose(hit) })

const skill = computed(() => skills.value.find((s) => s.id === skillId.value) ?? null)
const px = computed(() => (participationXp.value === '' ? data.value?.defaults.participation ?? 50 : Number(participationXp.value)))
const wx = computed(() => (winnerXp.value === '' ? data.value?.defaults.winner ?? 150 : Number(winnerXp.value)))
const winners = computed(() => participants.value.filter((p) => p.winner).length)
const valid = computed(() => title.value.trim() && /^\d{4}-\d{2}-\d{2}$/.test(date.value) && skillId.value && participants.value.length > 0 && Number.isInteger(px.value) && px.value >= 0 && Number.isInteger(wx.value) && wx.value >= 0)

const submit = () => run(async () => {
  const res = await $fetch<{ added: number, winnersAdded: number, alreadyRegistered: number, unknownMembers: number }>('/api/portal2/konton/eventxp', { method: 'POST', body: { title: title.value, date: date.value, skillId: skillId.value, participationXp: participationXp.value, winnerXp: winnerXp.value, participants: participants.value.map((p) => ({ memberId: p.member.id, winner: p.winner })) } })
  notice.value = `Registrerat: ${res.added} deltagare fick XP${res.winnersAdded ? `, ${res.winnersAdded} vinnare fick bonus` : ''}${res.alreadyRegistered ? ` (${res.alreadyRegistered} hade redan fått XP för det här eventet)` : ''}.`
  participants.value = []; attendees.value = []; eventId.value = ''; title.value = ''; autoSkill = true; skillId.value = ''; date.value = today()
  await refresh()
}, 'Kunde inte registrera eventet.')

const undo = (r: Recent) => run(async () => {
  if (!window.confirm(`Ångra "${r.title}"? XP:n för alla ${r.participants} deltagare${r.winners ? ' och vinnarna' : ''} tas bort. Achievements som redan delats ut ligger kvar.`)) return
  await $fetch(`/api/portal2/konton/eventxp/${encodeURIComponent(r.key)}`, { method: 'DELETE' })
  notice.value = 'Registreringen är borttagen.'
  await refresh()
}, 'Kunde inte ångra.')

const skillOf = (id: string) => skills.value.find((s) => s.id === id)
const when = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Stockholm' })
</script>

<template>
  <div class="p2-ev">
    <header class="p2-head">
      <div class="p2-head-text">
        <span class="p2-eyebrow">Konton</span>
        <h1 class="p2-h1">Event-XP</h1>
      </div>
    </header>

    <p v-if="error" class="p2-banner p2-banner--error" role="alert">Kunde inte hämta sidan.</p>
    <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}</p>
    <p v-if="notice" class="p2-banner" role="status">{{ notice }}</p>

    <div class="p2-split">
      <div style="flex: 3 1 460px; min-width: 0; display: flex; flex-direction: column; gap: 20px">
        <section class="p2-card p2-card--pad" style="gap: 14px" aria-label="Eventet">
          <h2 class="p2-h2">1. Vilket event?</h2>
          <div v-if="shopEvents.length" class="p2-field">
            <label class="p2-label" for="ev">Välj ett event från webbshopen (valfritt)</label>
            <select id="ev" v-model="eventId" class="p2-input" style="min-height: 46px" @change="pickEvent"><option value="">Annat event, veckoevent eller drop-in…</option><option v-for="e in shopEvents" :key="e.id" :value="e.id">{{ eventLabel(e) }}</option></select>
          </div>
          <div style="display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 10px">
            <div class="p2-field"><label class="p2-label" for="et">Eventets namn</label><input id="et" v-model="title" class="p2-input" style="min-height: 46px" maxlength="100" placeholder="t.ex. Friday Night Magic"></div>
            <div class="p2-field"><label class="p2-label" for="ed">Datum</label><input id="ed" v-model="date" type="date" class="p2-input" style="min-height: 46px"></div>
          </div>
          <div class="p2-field">
            <label class="p2-label" for="es">Vilket spel?</label>
            <select id="es" v-model="skillId" class="p2-input" style="min-height: 46px" @change="onSkillChange"><option value="">Välj spel…</option><option v-for="s in skills" :key="s.id" :value="s.id">{{ s.name }}</option></select>
            <span class="p2-note" style="font-size: 13px">Spelet föreslås utifrån namnet. XP:n går till den skillen.</span>
          </div>
          <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px">
            <div class="p2-field"><label class="p2-label" for="px">XP för deltagande</label><input id="px" v-model="participationXp" type="number" min="0" class="p2-input p2-input--mono" style="min-height: 46px" :placeholder="String(data?.defaults.participation ?? 50)"></div>
            <div class="p2-field"><label class="p2-label" for="wx">XP för vinst (bonus)</label><input id="wx" v-model="winnerXp" type="number" min="0" class="p2-input p2-input--mono" style="min-height: 46px" :placeholder="String(data?.defaults.winner ?? 150)"></div>
          </div>
        </section>

        <section class="p2-card p2-card--pad" style="gap: 12px" aria-label="Deltagare">
          <h2 class="p2-h2">2. Vilka deltog?</h2>
          <div v-if="eventId" style="display: flex; flex-direction: column; gap: 8px">
            <div style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center">
              <button type="button" class="p2-btn p2-btn--sm" :disabled="busy || loadingAttendees" @click="loadAttendees">{{ loadingAttendees ? 'Hämtar…' : 'Hämta anmälda' }}</button>
              <template v-if="attendees.length">
                <button type="button" class="p2-btn p2-btn--sm" :disabled="!canEditMembers" @click="addAttendees(true)">Lägg till incheckade</button>
                <button type="button" class="p2-btn p2-btn--sm" :disabled="!canEditMembers" @click="addAttendees(false)">Lägg till alla anmälda</button>
              </template>
            </div>
            <p v-if="attendees.length" class="p2-note">{{ attendees.length }} anmälda · {{ matched.filter((x) => x.m).length }} är medlemmar på e-post · {{ attendees.filter((a) => a.checkedIn).length }} incheckade.</p>
            <p v-if="matched.some((x) => !x.m)" class="p2-note" style="font-size: 13px">Hittades inte som medlemmar (lägg till dem nedan om de har konto, eller starta ett åt dem): {{ matched.filter((x) => !x.m).map((x) => x.a.customerName || x.a.email || 'okänd').join(', ') }}</p>
          </div>

          <input v-model="query" class="p2-input" style="min-height: 46px" placeholder="Skanna medlemskort, eller sök namn, telefon eller e-post" autocomplete="off" aria-label="Lägg till deltagare">
          <div v-if="matches.length" class="p2-pickList" role="listbox"><button v-for="m in matches" :key="m.id" type="button" role="option" class="p2-pick" @click="choose(m)"><strong>{{ nameOf(m) }}</strong> <span class="p2-note">{{ [m.email, m.phone].filter(Boolean).join(' · ') }}</span></button></div>

          <div v-if="participants.length" class="p2-plist">
            <div v-for="p in participants" :key="p.member.id" class="p2-prow">
              <span style="flex: 1 1 auto; min-width: 0"><strong>{{ nameOf(p.member) }}</strong><span class="p2-note"> {{ p.member.email || p.member.phone || '' }}</span></span>
              <label class="p2-win"><input v-model="p.winner" type="checkbox"> Vinnare</label>
              <button type="button" class="p2-all p2-all--danger" :aria-label="`Ta bort ${nameOf(p.member)}`" @click="participants.splice(participants.indexOf(p), 1)">×</button>
            </div>
          </div>
          <p v-else class="p2-note">Inga deltagare än.</p>

          <div class="p2-total">
            <span v-if="participants.length"><strong>{{ participants.length }}</strong> deltagare × <strong>+{{ px }} XP</strong>{{ skill ? ` i ${skill.name}` : '' }}{{ winners ? ` · ${winners} vinnare × +${wx} XP` : '' }}</span>
            <span v-else class="p2-note">Lägg till deltagare ovan.</span>
            <button type="button" class="p2-btn p2-btn--primary" :disabled="busy || !valid || !canEditMembers" @click="submit">{{ busy ? 'Registrerar…' : 'Registrera event' }}</button>
          </div>
          <p class="p2-note" style="font-size: 13px">Registrerar du samma event och datum igen hoppas de som redan fått XP över. Achievements delas ut när kunden öppnar sitt konto.</p>
        </section>
      </div>

      <aside class="p2-card p2-card--pad" style="flex: 1 1 280px; max-width: 400px; gap: 10px; align-self: flex-start" aria-label="Senaste event">
        <h2 class="p2-h2">Senast registrerade</h2>
        <div v-for="r in recent" :key="r.key" class="p2-recent">
          <div style="display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto">
            <strong>{{ r.title }}</strong>
            <span class="p2-note">{{ skillOf(r.skillId)?.name ?? r.skillId }} · {{ r.participants }} deltagare{{ r.winners ? ` · ${r.winners} vinnare` : '' }}</span>
            <span class="p2-note" style="font-size: 12px">{{ when(r.at) }}{{ r.createdBy ? ` · ${r.createdBy}` : '' }}</span>
          </div>
          <button type="button" class="p2-all p2-all--danger" :disabled="busy || !canEditMembers" @click="undo(r)">Ångra</button>
        </div>
        <p v-if="!recent.length" class="p2-note">Inga event registrerade än.</p>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.p2-ev { display: flex; flex-direction: column; gap: 20px; }
.p2-pickList { display: flex; flex-direction: column; border: 1px solid var(--p2-line); border-radius: 10px; overflow: hidden; }
.p2-pick { font: inherit; text-align: left; padding: 12px 14px; background: #fff; border: 0; border-bottom: 1px solid var(--p2-line-soft); cursor: pointer; display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: baseline; }
.p2-pick:hover { background: var(--p2-side); }
.p2-plist { display: flex; flex-direction: column; gap: 6px; }
.p2-prow { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border: 1px solid var(--p2-line); border-radius: 10px; }
.p2-win { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; font-weight: 600; cursor: pointer; }
.p2-win input { width: 20px; height: 20px; accent-color: var(--p2-accent); }
.p2-total { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; padding-top: 12px; border-top: 1px solid var(--p2-line); }
.p2-recent { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border: 1px solid var(--p2-line); border-radius: 12px; }
.p2-all { font: inherit; font-size: 13px; font-weight: 600; min-height: 36px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--p2-accent); background: #fff; color: var(--p2-accent); cursor: pointer; }
.p2-all--danger { border-color: var(--p2-input); color: var(--p2-danger); }
.p2-all:disabled { opacity: 0.55; cursor: not-allowed; }
</style>
