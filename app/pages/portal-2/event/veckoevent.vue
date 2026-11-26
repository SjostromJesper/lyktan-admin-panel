<script setup lang="ts">
// Weekly events: edit the rule, cancel single occurrences (e.g. Christmas) and create the concrete
// ticket events for the coming weeks. The extra fields need migration 0047 (banner shown until then).
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Veckoevent' })

type Item = {
  id: string, name: string, game: string, weekday: number, start: string, end: string, tableIds: string[], active: boolean
  maxSeats: number | null, priceKr: number | null, validFrom: string | null, validTo: string | null, publishWeeksAhead: number
}
type Result = {
  today: string, migrated: boolean, items: Item[]
  exceptions: { recurringId: string, date: string, note: string | null }[]
  tables: { id: string, name: string, kind: string, capacity: number }[]
}

const { data, error, refresh } = await useFetch<Result>('/api/portal2/weekly')
const { canEditBookings, canEditEvents } = usePermissions()
const canEdit = computed(() => canEditBookings.value && (data.value?.migrated ?? false))

const DAYS = ['Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag', 'Söndag']
const SHORT = ['Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör', 'Sön']
const MON = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
const GAMES = ['Magic', 'Pokémon', 'Riftbound', 'One Piece', 'Sorcery', 'Cyberpunk', 'Warhammer', 'Brädspel', 'Moonstone', 'Annat']
const COLORS: Record<string, string> = { Magic: '#c43c00', 'Pokémon': '#8a6100', Riftbound: '#1d4ed8', 'One Piece': '#b42318', Sorcery: '#0f766e', Cyberpunk: '#6d28d9', Warhammer: '#1f6b3a', 'Brädspel': '#66625c' }

const items = computed(() => data.value?.items ?? [])
const selId = ref<string | null>(null)
const isNew = ref(false)

type Form = { name: string, game: string, weekday: number, start: string, end: string, tableIds: string[], active: boolean, maxSeats: number | string, priceKr: number | string, validFrom: string, validTo: string, publishWeeksAhead: number }
const blank = (): Form => ({ name: '', game: 'Magic', weekday: 3, start: '18:00', end: '21:00', tableIds: [], active: true, maxSeats: 16, priceKr: 0, validFrom: '', validTo: '', publishWeeksAhead: 2 })
const form = reactive<Form>(blank())

const cur = computed(() => (isNew.value ? null : items.value.find((i) => i.id === selId.value) ?? items.value[0] ?? null))
const loadForm = (i: Item | null) => {
  if (!i) return
  Object.assign(form, { name: i.name, game: i.game || 'Annat', weekday: i.weekday, start: i.start, end: i.end, tableIds: [...i.tableIds], active: i.active, maxSeats: i.maxSeats ?? '', priceKr: i.priceKr ?? '', validFrom: i.validFrom ?? '', validTo: i.validTo ?? '', publishWeeksAhead: i.publishWeeksAhead })
}
watch(cur, loadForm, { immediate: true })

const pick = (id: string) => { isNew.value = false; selId.value = id; saved.value = false; message.value = '' }
const addNew = () => { isNew.value = true; Object.assign(form, blank()); saved.value = false; message.value = '' }

const tableNames = (ids: string[]) => (data.value?.tables ?? []).filter((t) => ids.includes(t.id)).map((t) => t.name)
const toggleTable = (id: string) => { form.tableIds = form.tableIds.includes(id) ? form.tableIds.filter((x) => x !== id) : [...form.tableIds, id] }

const week = computed(() => DAYS.map((name, d) => ({ name, items: items.value.filter((i) => i.weekday === d).sort((a, b) => a.start.localeCompare(b.start)) })))

const excepted = computed(() => new Set((data.value?.exceptions ?? []).filter((e) => e.recurringId === cur.value?.id).map((e) => e.date)))
const next = computed(() => {
  const c = cur.value
  if (!c || !data.value) return []
  const today = new Date(`${data.value.today}T12:00:00Z`)
  const first = new Date(today.getTime() + ((c.weekday - (today.getUTCDay() + 6) % 7 + 7) % 7) * 86400000)
  const out: { iso: string, label: string, status: string, off: boolean, holiday: boolean }[] = []
  for (let k = 0; out.length < 6 && k < 40; k++) {
    const dt = new Date(first.getTime() + k * 7 * 86400000)
    const iso = dt.toISOString().slice(0, 10)
    if (c.validFrom && iso < c.validFrom) continue
    if (c.validTo && iso > c.validTo) break
    const m = dt.getUTCMonth(), day = dt.getUTCDate()
    const holiday = (m === 11 && (day === 24 || day === 25 || day === 31)) || (m === 0 && day === 1)
    const off = excepted.value.has(iso)
    const weeksAway = (dt.getTime() - today.getTime()) / (7 * 86400000)
    out.push({ iso, label: `${SHORT[c.weekday]} ${day} ${MON[m]} · ${c.start}`, off, holiday, status: !c.active ? 'Pausad' : off ? 'Inställt' : holiday ? 'Helgdag?' : weeksAway <= c.publishWeeksAhead ? 'På sajten' : 'Publiceras senare' })
  }
  return out
})

const busy = ref(false)
const saved = ref(false)
const message = ref('')
const errorText = ref('')

const run = async (fn: () => Promise<void>, fallback: string) => {
  busy.value = true
  errorText.value = ''
  message.value = ''
  try {
    await fn()
  } catch (err: any) {
    errorText.value = err?.data?.statusMessage || fallback
  } finally {
    busy.value = false
  }
}

const payload = () => ({ ...form, maxSeats: form.maxSeats === '' ? null : Number(form.maxSeats), priceKr: form.priceKr === '' ? null : Number(form.priceKr) })

const save = () => run(async () => {
  if (isNew.value) {
    const res = await $fetch<{ id: string }>('/api/portal2/weekly', { method: 'POST', body: payload() })
    await refresh()
    isNew.value = false
    selId.value = res.id
    saved.value = true
    return
  }
  let res = await $fetch<{ sync: { changeBlocked: string[], cancelBlocked: string[], updated: string[], removed: string[] } }>(`/api/portal2/weekly/${cur.value!.id}`, { method: 'PATCH', body: payload() })
  const blocked = [...new Set([...res.sync.changeBlocked, ...res.sync.cancelBlocked])]
  if (blocked.length && window.confirm(`${blocked.length} kommande tillfällen har anmälda och ändrades inte (${blocked.join(', ')}). Ändra dem ändå?`)) {
    res = await $fetch(`/api/portal2/weekly/${cur.value!.id}`, { method: 'PATCH', body: { ...payload(), confirmSold: true } })
  }
  await refresh()
  saved.value = true
  message.value = `${res.sync.updated.length} tillfällen uppdaterade, ${res.sync.removed.length} borttagna från sajten.`
}, 'Kunde inte spara – inget har ändrats.')

const remove = () => run(async () => {
  if (!cur.value || !window.confirm(`Ta bort "${cur.value.name}"? Kommande tillfällen utan anmälda tas bort från sajten.`)) return
  await $fetch(`/api/portal2/weekly/${cur.value.id}`, { method: 'DELETE' })
  selId.value = null
  await refresh()
}, 'Kunde inte ta bort')

const toggleOccurrence = (o: { iso: string, off: boolean }) => run(async () => {
  const body = { recurringId: cur.value!.id, date: o.iso, cancel: !o.off }
  try {
    await $fetch('/api/portal2/weekly/exceptions', { method: 'POST', body })
  } catch (err: any) {
    if (err?.statusCode === 409 && window.confirm(`${err.data.statusMessage}`)) {
      await $fetch('/api/portal2/weekly/exceptions', { method: 'POST', body: { ...body, confirmSold: true } })
    } else {
      throw err
    }
  }
  await refresh()
}, 'Kunde inte ändra tillfället')

const generate = () => run(async () => {
  const res = await $fetch<{ created: unknown[], problems: string[] }>('/api/portal2/weekly/generate', { method: 'POST' })
  message.value = `${res.created.length} nya tillfällen skapade.${res.problems.length ? ' Problem: ' + res.problems.join(' · ') : ''}`
}, 'Kunde inte skapa tillfällen')

const active = computed(() => items.value.filter((i) => i.active).length)
</script>

<template>
  <div class="p2-weekly">
    <header class="p2-head">
      <div class="p2-head-text">
        <NuxtLink to="/portal-2/event" style="font-size: 14px">← Alla event</NuxtLink>
        <h1 class="p2-h1">Veckoevent</h1>
        <span class="p2-note" style="font-size: 14px">{{ active }} aktiva · {{ items.length - active }} pausade</span>
      </div>
      <div style="display: flex; gap: 10px; flex-wrap: wrap">
        <button type="button" class="p2-btn p2-btn--outline p2-btn--pill" :disabled="busy || !canEdit || !canEditEvents" title="Skapar biljettevent för kommande veckor (för regler med platser och pris)" @click="generate">Skapa tillfällen nu</button>
        <button type="button" class="p2-btn p2-btn--primary p2-btn--pill" :disabled="!canEdit" @click="addNew">+ Nytt veckoevent</button>
      </div>
    </header>

    <p v-if="error" class="p2-banner p2-banner--error" role="alert">Kunde inte hämta veckoeventen.</p>
    <p v-if="data && !data.migrated" class="p2-banner">Spel, platser, pris, giltighetstid, publiceringsfönster och inställda tillfällen sparas först när migration 0047 är körd i Supabase. Tills dess är sidan i läsläge.</p>
    <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}</p>
    <p v-if="message" class="p2-banner" role="status">{{ message }}</p>

    <section class="p2-card p2-table-scroll" aria-label="Veckoschema">
      <div style="min-width: 900px; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr))">
        <div v-for="d in week" :key="d.name" class="p2-wd">
          <div style="padding: 0 4px 4px"><span style="font-size: 15px; font-weight: 600">{{ d.name }}</span></div>
          <button v-for="e in d.items" :key="e.id" type="button" class="p2-we" :class="{ 'is-on': !isNew && cur?.id === e.id, 'is-off': !e.active }" @click="pick(e.id)">
            <span style="display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--p2-mute)">
              <span aria-hidden="true" style="width: 8px; height: 8px; border-radius: 50%" :style="{ background: COLORS[e.game] ?? '#66625c' }" />{{ e.game || 'Event' }}
            </span>
            <span style="font-size: 14px; font-weight: 600; line-height: 1.25">{{ e.name }}</span>
            <span class="p2-mono" style="font-size: 12px; color: var(--p2-chip-text)">{{ e.start }}–{{ e.end }}</span>
            <span style="font-size: 12px; font-weight: 500" :style="{ color: e.active ? 'var(--p2-mute)' : 'var(--p2-warn)' }">{{ e.active ? (tableNames(e.tableIds).join(', ') || 'Inga bord') : 'Pausad' }}</span>
          </button>
        </div>
      </div>
    </section>

    <section v-if="cur || isNew" class="p2-card" style="padding: 22px 24px; display: flex; flex-wrap: wrap; gap: 28px; overflow: visible" aria-label="Redigera veckoevent">
      <div style="flex: 3 1 480px; min-width: 0; display: flex; flex-direction: column; gap: 18px">
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px">
          <h2 style="font-size: 20px; font-weight: 600">{{ isNew ? 'Nytt veckoevent' : cur?.name }}</h2>
          <div class="p2-seg" role="group" aria-label="Status">
            <button type="button" :aria-pressed="form.active" :disabled="!canEdit" @click="form.active = true">Aktiv</button>
            <button type="button" :aria-pressed="!form.active" :disabled="!canEdit" @click="form.active = false">Pausad</button>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px">
          <div class="p2-field"><label class="p2-label" for="namn">Namn</label><input id="namn" v-model="form.name" :disabled="!canEdit" class="p2-input" style="font-size: 15px"></div>
          <div class="p2-field"><label class="p2-label" for="spel">Spel</label><select id="spel" v-model="form.game" :disabled="!canEdit" class="p2-input" style="font-size: 15px"><option v-for="g in GAMES" :key="g" :value="g">{{ g }}</option></select></div>
        </div>

        <div class="p2-field" style="gap: 8px">
          <span class="p2-label">Veckodag</span>
          <div role="group" aria-label="Veckodag" style="display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px">
            <button v-for="(s, d) in SHORT" :key="s" type="button" class="p2-pill" :aria-pressed="form.weekday === d" :disabled="!canEdit" @click="form.weekday = d">{{ s }}</button>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px">
          <div class="p2-field"><label class="p2-label" for="fran">Börjar</label><input id="fran" v-model="form.start" type="time" :disabled="!canEdit" class="p2-input p2-input--mono" style="font-size: 15px"></div>
          <div class="p2-field"><label class="p2-label" for="till">Slutar</label><input id="till" v-model="form.end" type="time" :disabled="!canEdit" class="p2-input p2-input--mono" style="font-size: 15px"></div>
          <div class="p2-field"><label class="p2-label" for="max">Max platser</label><input id="max" v-model="form.maxSeats" type="number" min="1" :disabled="!canEdit" class="p2-input p2-input--mono" style="font-size: 15px" placeholder="—"></div>
          <div class="p2-field"><label class="p2-label" for="pris">Pris (kr)</label><input id="pris" v-model="form.priceKr" type="number" min="0" :disabled="!canEdit" class="p2-input p2-input--mono" style="font-size: 15px" placeholder="—"></div>
        </div>
        <span class="p2-note" style="margin-top: -8px">Med platser och pris skapas ett biljettevent per tillfälle i Shopify. Utan dem är det bara ett återkommande bordsevent.</span>

        <div class="p2-field" style="gap: 8px">
          <span class="p2-label">Bord som bokas automatiskt</span>
          <div role="group" aria-label="Bord" style="display: flex; flex-wrap: wrap; gap: 6px">
            <button v-for="t in data?.tables" :key="t.id" type="button" class="p2-pill p2-pill--wide" :aria-pressed="form.tableIds.includes(t.id)" :disabled="!canEdit" @click="toggleTable(t.id)">{{ t.name }}</button>
          </div>
          <span class="p2-note">Borden spärras i Bordsbokningar för varje tillfälle, så att medlemmar inte kan boka dem.</span>
        </div>

        <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px">
          <div class="p2-field"><label class="p2-label" for="gfran">Gäller från</label><input id="gfran" v-model="form.validFrom" type="date" :disabled="!canEdit" class="p2-input" style="font-size: 14px"></div>
          <div class="p2-field"><label class="p2-label" for="gtill">Gäller till</label><input id="gtill" v-model="form.validTo" type="date" :disabled="!canEdit" class="p2-input" style="font-size: 14px"></div>
          <div class="p2-field"><label class="p2-label" for="pub">Publicera på sajten</label>
            <select id="pub" v-model.number="form.publishWeeksAhead" :disabled="!canEdit" class="p2-input" style="font-size: 14px"><option :value="1">1 vecka i förväg</option><option :value="2">2 veckor i förväg</option><option :value="4">4 veckor i förväg</option></select>
          </div>
        </div>
        <span class="p2-note" style="margin-top: -8px">Lämna "Gäller till" tomt för tillsvidare. Säsongsevent som FNM kan sluta när säsongen tar slut.</span>
      </div>

      <div style="flex: 2 1 300px; min-width: 0; display: flex; flex-direction: column; gap: 14px">
        <h3 style="font-size: 16px; font-weight: 600">Kommande tillfällen</h3>
        <p v-if="isNew" class="p2-note">Spara regeln först, så visas tillfällena här.</p>
        <div v-for="n in next" :key="n.iso" style="display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 0 12px; border: 1px solid var(--p2-line); border-radius: 10px" :style="{ background: n.off ? '#faf9f7' : '#fff' }">
          <span style="flex: 1 1 auto; font-size: 15px" :style="{ textDecoration: n.off ? 'line-through' : 'none', color: n.off ? 'var(--p2-mute)' : undefined }">{{ n.label }}</span>
          <span class="p2-note" :style="{ color: n.holiday && !n.off ? 'var(--p2-warn)' : undefined }">{{ n.status }}</span>
          <button type="button" class="p2-btn p2-btn--sm" style="min-height: 36px; font-size: 13px" :disabled="busy || !canEdit" @click="toggleOccurrence(n)">{{ n.off ? 'Återställ' : 'Ställ in' }}</button>
        </div>
        <span class="p2-note">Ställ in enstaka veckor, till exempel jul och nyår, utan att ändra resten. Har någon anmält sig varnas du först.</span>
        <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: auto; padding-top: 12px; border-top: 1px solid var(--p2-line)">
          <button type="button" class="p2-btn p2-btn--primary" :disabled="busy || !canEdit || !form.name" @click="save">{{ busy ? 'Sparar…' : saved ? 'Sparat ✓' : 'Spara ändringar' }}</button>
          <button v-if="!isNew" type="button" class="p2-btn" :disabled="busy || !canEdit" style="color: var(--p2-danger); border-color: var(--p2-danger)" @click="remove">Ta bort</button>
        </div>
      </div>
    </section>
    <p v-else-if="data" class="p2-card p2-empty">Inga veckoevent finns än.</p>
  </div>
</template>

<style scoped>
.p2-weekly { display: flex; flex-direction: column; gap: 22px; }
.p2-wd { display: flex; flex-direction: column; gap: 8px; padding: 14px 10px 16px; border-right: 1px solid var(--p2-line-soft); min-height: 260px; }
.p2-we { font: inherit; text-align: left; display: flex; flex-direction: column; gap: 3px; padding: 10px; border-radius: 10px; border: 2px solid var(--p2-line); background: #fff; color: var(--p2-text); cursor: pointer; }
.p2-we.is-on { border-color: var(--p2-accent); }
.p2-we.is-off { border-style: dashed; border-color: var(--p2-input); opacity: 0.7; }
.p2-pill { font: inherit; font-size: 14px; min-height: 44px; border-radius: 10px; border: 1px solid var(--p2-input); background: #fff; color: var(--p2-text); font-weight: 500; cursor: pointer; }
.p2-pill:disabled { cursor: not-allowed; }
.p2-pill[aria-pressed='true'] { background: var(--p2-text); color: #fff; border-color: var(--p2-text); }
.p2-pill--wide { min-height: 40px; padding: 0 14px; border-radius: 999px; }
.p2-pill--wide[aria-pressed='true'] { background: var(--p2-warn-bg); color: #7a2600; border-color: var(--p2-accent); }
</style>
