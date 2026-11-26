<script setup lang="ts">
// Special events with a clash-aware calendar: create, publish to the site, portal
// registration, check-in, "Kopiera till nästa vecka" and a mailto for the participants.
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Event' })

type Ev = {
  key: string, source: 'shopify' | 'oneoff' | 'weekly', productId: string | null, variantId: string | null, date: string, time: string, endTime: string | null
  title: string, game: string, tables: string[], priceKr: number | null, booked: number | null, max: number | null, web: boolean, draft: boolean, shopifyUrl: string | null
  portal: { required: boolean, registered: boolean, name: string | null } | null, needsAction: boolean
}
type Result = { today: string, events: Ev[] }
type Attendee = { orderId: string, orderName: string, customerName: string | null, email: string | null, variantId: string | null, quantity: number, fulfillmentStatus: string, checkedIn: boolean }

const { data, error, refresh } = useFetch<Result>('/api/portal2/events', { key: 'p2-events', server: false })
const { canEditEvents } = usePermissions()

const tab = ref<'kommande' | 'atgard' | 'utkast'>('kommande')
const selKey = ref<string | null>(null)

const needsAction = (e: Ev) => e.needsAction
// Weekly events are managed under Veckoevent; this page is only for special events.
const events = computed(() => (data.value?.events ?? []).filter((e) => e.source !== 'weekly'))
const todo = computed(() => events.value.filter(needsAction).length)
const shown = computed(() =>
  events.value.filter((e) => (tab.value === 'kommande' ? !e.draft : tab.value === 'atgard' ? needsAction(e) : e.draft))
)

const selected = computed(() => shown.value.find((e) => e.key === selKey.value) ?? shown.value[0] ?? null)

const WD = ['sön', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör']
const MON = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
const parts = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`)
  return { wd: WD[d.getUTCDay()], day: d.getUTCDate(), mon: MON[d.getUTCMonth()] }
}
const daysTo = (iso: string) => Math.round((new Date(`${iso}T12:00:00Z`).getTime() - new Date(`${data.value!.today}T12:00:00Z`).getTime()) / 86400000)
const leftText = (n: number) => (n <= 0 ? 'idag' : n === 1 ? 'imorgon' : `om ${n} d`)
const pct = (e: Ev) => (e.max ? Math.round(Math.min(1, (e.booked ?? 0) / e.max) * 100) : 0)
const full = (e: Ev) => e.max != null && e.max > 0 && (e.booked ?? 0) >= e.max

// Signups for the selected Shopify event (existing route, filtered to the occasion).
const allAttendees = ref<Attendee[]>([])
const attendees = computed(() => allAttendees.value.filter((a) => !selected.value?.variantId || !a.variantId || a.variantId === selected.value.variantId))
const loadingAttendees = ref(false)
const loadAttendees = async () => {
  const e = selected.value
  allAttendees.value = []
  if (!e?.productId) return
  loadingAttendees.value = true
  try {
    allAttendees.value = (await $fetch<{ attendees: Attendee[] }>(`/api/events/${e.productId}`)).attendees
  } catch {
    allAttendees.value = []
  } finally {
    loadingAttendees.value = false
  }
}
watch(() => selected.value?.key, loadAttendees, { immediate: true })

const notice = ref('')
const errorText = ref('')
const busy = ref(false)
const run = async (fn: () => Promise<void>, fallback: string) => {
  busy.value = true
  errorText.value = ''
  notice.value = ''
  try {
    await fn()
  } catch (err: any) {
    errorText.value = err?.data?.statusMessage || fallback
  } finally {
    busy.value = false
  }
}
const reload = async () => { await refresh(); await loadAttendees() }

const toggleCheckin = (a: Attendee) => run(async () => {
  // The route replaces the whole set of checked-in orders for the product.
  const set = new Set(allAttendees.value.filter((x) => x.checkedIn).map((x) => x.orderId))
  if (a.checkedIn) set.delete(a.orderId)
  else set.add(a.orderId)
  await $fetch(`/api/events/${selected.value!.productId}/checkins`, { method: 'POST', body: { orderIds: [...set] } })
  await loadAttendees()
}, 'Kunde inte spara incheckningen')

const setWeb = (publish: boolean) => run(async () => {
  if (publish && !window.confirm('Eventet publiceras på alla säljkanaler och syns på butiklyktan.se. Fortsätta?')) return
  await $fetch('/api/portal2/events/publish', { method: 'POST', body: { productId: selected.value!.productId, publish } })
  notice.value = publish ? 'Eventet är publicerat.' : 'Eventet är borttaget från sajten (utkast).'
  await reload()
}, 'Kunde inte ändra publiceringen')

const PORTALS = ['Ingen portal krävs', 'WPN / EventLink', 'Play! Pokémon', 'Bandai TCG+', 'Riftbound-portalen', 'Melee', 'Annan portal']
const setPortal = (patch: { portalRegistered?: boolean, portalName?: string }) => run(async () => {
  await $fetch('/api/portal2/events/status', { method: 'POST', body: { eventKey: selected.value!.key, ...patch } })
  await reload()
}, 'Kunde inte spara portalstatusen')

const copyNext = () => run(async () => {
  if (!window.confirm('Skapar ett utkast av eventet en vecka senare. Fortsätta?')) return
  const res = await $fetch<{ productId: string, warnings: string[] }>('/api/portal2/events/copy', { method: 'POST', body: { productId: selected.value!.productId } })
  notice.value = `Utkast skapat (produkt ${res.productId}).${res.warnings.length ? ' ' + res.warnings.join(' ') : ''}`
  tab.value = 'utkast'
  await reload()
}, 'Kunde inte kopiera eventet')

// No mail service in the app yet: opens the mail client with all participants in BCC.
const mailto = computed(() => {
  const emails = [...new Set(attendees.value.map((a) => a.email).filter(Boolean))] as string[]
  return emails.length ? `mailto:?bcc=${encodeURIComponent(emails.join(','))}&subject=${encodeURIComponent(selected.value?.title ?? '')}` : null
})

// --- New event ---
const form = reactive({ open: false, title: '', date: '', time: '18:00', endTime: '22:00', priceKr: 0 as number | string, seats: 16 as number | string, description: '', publishNow: false, busy: false, error: '' })
const openNew = (date = '') => {
  Object.assign(form, { open: true, title: '', date, time: '18:00', endTime: '22:00', priceKr: 0, seats: 16, description: '', publishNow: false, busy: false, error: '' })
}
const submitNew = async () => {
  form.busy = true
  form.error = ''
  try {
    const res = await $fetch<{ productId: string, published: boolean, warnings: string[] }>('/api/portal2/events', { method: 'POST', body: { title: form.title, description: form.description, date: form.date, time: form.time, endTime: form.endTime, priceKr: Number(form.priceKr), seats: Number(form.seats), publish: form.publishNow } })
    form.open = false
    notice.value = `Eventet är skapat som ${res.published ? 'publicerat' : 'utkast'}.${res.warnings.length ? ' ' + res.warnings.join(' ') : ''}`
    calCache.value = {}
    await Promise.all([refresh(), loadMonth(calMonth.value, true)])
  } catch (err: any) {
    form.error = err?.data?.statusMessage || 'Kunde inte skapa eventet.'
  } finally {
    form.busy = false
  }
}

// --- Calendar: everything that occupies the shop, so a new event doesn't clash ---
type CalItem = { kind: 'special' | 'weekly' | 'booking', title: string, start: string, end: string | null, tables: string[], note?: string }
type CalMonth = { month: string, today: string, days: Record<string, CalItem[]> }
const calMonth = ref((new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })).slice(0, 7))
const calCache = ref<Record<string, CalMonth>>({})
const calError = ref('')
const calDay = ref<string | null>(null)
const loadMonth = async (m: string, force = false) => {
  if (!force && calCache.value[m]) return
  try {
    calCache.value = { ...calCache.value, [m]: await $fetch<CalMonth>('/api/portal2/events/calendar', { query: { month: m } }) }
    calError.value = ''
  } catch {
    calError.value = 'Kunde inte hämta kalendern.'
  }
}
onMounted(() => loadMonth(calMonth.value))
watch(calMonth, (m) => loadMonth(m))
const shiftMonth = (n: number) => {
  const [y, m] = calMonth.value.split('-').map(Number) as [number, number]
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  calMonth.value = d.toISOString().slice(0, 7)
}
const MONTH_FULL = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december']
const calTitle = computed(() => { const [y, m] = calMonth.value.split('-').map(Number) as [number, number]; return `${MONTH_FULL[m - 1]} ${y}` })
const calToday = computed(() => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' }))
// Monday-first grid: leading blanks, then every day of the month.
const calCells = computed(() => {
  const [y, m] = calMonth.value.split('-').map(Number) as [number, number]
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${calMonth.value}-${String(i + 1).padStart(2, '0')}`)] as (string | null)[]
})
const itemsOn = (date: string) => calCache.value[date.slice(0, 7)]?.days[date] ?? []
const specials = (date: string) => itemsOn(date).filter((i) => i.kind === 'special')
const weeklies = (date: string) => itemsOn(date).filter((i) => i.kind === 'weekly')
const bookingCount = (date: string) => itemsOn(date).filter((i) => i.kind === 'booking').length
const KIND_LABEL: Record<CalItem['kind'], string> = { special: 'Event', weekly: 'Veckoevent', booking: 'Bokning' }
const range = (i: CalItem) => `${i.start}${i.end ? `–${i.end}` : ''}`
const dayLabel = (iso: string) => { const x = parts(iso); return `${x.wd} ${x.day} ${x.mon}` }
const pickDay = async (date: string) => { calDay.value = date }

// Overlap check for the new-event dialog (events without an end time are assumed to last 3 hours).
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return (h ?? 0) * 60 + (m ?? 0) }
const clashes = computed(() => {
  if (!form.open || !form.date || !form.time || !form.endTime) return { events: [] as CalItem[], bookings: 0 }
  const s = toMin(form.time), e = toMin(form.endTime)
  const hit = (i: CalItem) => toMin(i.start) < e && s < (i.end ? toMin(i.end) : toMin(i.start) + 180)
  const list = itemsOn(form.date)
  return { events: list.filter((i) => i.kind !== 'booking' && hit(i)), bookings: list.filter((i) => i.kind === 'booking' && hit(i)).length }
})
watch(() => form.date, (d) => { if (d) loadMonth(d.slice(0, 7)) })

const checkedCount = computed(() => attendees.value.filter((a) => a.checkedIn).length)
const kr = (n: number) => `${n.toLocaleString('sv-SE')} kr`
</script>

<template>
  <div class="p2-events">
    <header class="p2-head">
      <div class="p2-head-text">
        <span class="p2-eyebrow">{{ data ? `${events.filter((e) => !e.draft).length} kommande · ${todo} behöver publiceras` : 'Hämtar…' }}</span>
        <h1 class="p2-h1">Event</h1>
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 10px; align-items: center">
        <div class="p2-seg" role="group" aria-label="Visa">
          <button type="button" :aria-pressed="tab === 'kommande'" @click="tab = 'kommande'">Kommande</button>
          <button type="button" :aria-pressed="tab === 'atgard'" @click="tab = 'atgard'">Kräver åtgärd ({{ todo }})</button>
          <button type="button" :aria-pressed="tab === 'utkast'" @click="tab = 'utkast'">Utkast</button>
        </div>
        <NuxtLink to="/portal-2/event/konkurrens" class="p2-btn p2-btn--pill">One Piece i närheten</NuxtLink>
        <NuxtLink to="/portal-2/event/veckoevent" class="p2-btn p2-btn--outline p2-btn--pill">Veckoevent</NuxtLink>
        <button type="button" class="p2-btn p2-btn--primary p2-btn--pill" :disabled="!canEditEvents" @click="openNew(calDay ?? '')">+ Nytt event</button>
      </div>
    </header>

    <p v-if="error" class="p2-banner p2-banner--error" role="alert">Kunde inte hämta event.</p>
    <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}</p>
    <p v-if="notice" class="p2-banner" role="status">{{ notice }}</p>

    <section class="p2-cal" aria-label="Kalender">
      <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px">
        <h2 style="font-size: 17px; font-weight: 600; text-transform: capitalize">{{ calTitle }}</h2>
        <div style="display: flex; gap: 8px; align-items: center">
          <button type="button" class="p2-all" aria-label="Föregående månad" @click="shiftMonth(-1)">‹</button>
          <button type="button" class="p2-all" @click="calMonth = calToday.slice(0, 7)">Idag</button>
          <button type="button" class="p2-all" aria-label="Nästa månad" @click="shiftMonth(1)">›</button>
        </div>
      </div>
      <p v-if="calError" class="p2-banner p2-banner--error" role="alert">{{ calError }}</p>
      <div class="p2-cal-grid" role="grid">
        <span v-for="w in ['mån', 'tis', 'ons', 'tor', 'fre', 'lör', 'sön']" :key="w" class="p2-note p2-cal-wd">{{ w }}</span>
        <template v-for="(d, i) in calCells" :key="i">
          <span v-if="!d" />
          <button v-else type="button" class="p2-cal-day" :class="{ 'is-on': calDay === d, 'is-today': d === calToday, 'is-past': d < calToday }" @click="pickDay(d)">
            <span class="p2-cal-num">{{ Number(d.slice(8)) }}</span>
            <span v-for="(s, k) in specials(d)" :key="`s${k}`" class="p2-cal-chip p2-cal-chip--sp">{{ s.start }} {{ s.title }}</span>
            <span v-for="(s, k) in weeklies(d)" :key="`w${k}`" class="p2-cal-chip">{{ s.start }} {{ s.title }}</span>
            <span v-if="bookingCount(d)" class="p2-note" style="font-size: 11px">{{ bookingCount(d) }} bokn.</span>
          </button>
        </template>
      </div>
      <div class="p2-cal-legend p2-note"><span class="p2-cal-chip p2-cal-chip--sp">Event</span> <span class="p2-cal-chip">Veckoevent</span> Bordsbokningar visas som antal. Välj en dag för detaljer.</div>

      <div v-if="calDay" class="p2-cal-detail">
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px">
          <h3 style="font-size: 16px; font-weight: 600">{{ dayLabel(calDay) }}</h3>
          <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="!canEditEvents || calDay < calToday" @click="openNew(calDay)">+ Event den här dagen</button>
        </div>
        <div v-for="(it, k) in itemsOn(calDay)" :key="k" class="p2-cal-line">
          <span class="p2-mono" style="width: 96px; flex: none">{{ range(it) }}</span>
          <span class="p2-tag" style="flex: none">{{ KIND_LABEL[it.kind] }}</span>
          <span style="flex: 1 1 auto; min-width: 0">{{ it.title }}{{ it.note ? ` (${it.note})` : '' }}</span>
          <span class="p2-note">{{ it.tables.join(', ') }}</span>
        </div>
        <p v-if="!itemsOn(calDay).length" class="p2-note">Inget inplanerat den här dagen.</p>
      </div>
    </section>

    <div class="p2-split">
      <section aria-label="Våra event" style="flex: 3 1 460px; min-width: 0; display: flex; flex-direction: column; gap: 10px">
        <button v-for="e in shown" :key="e.key" type="button" class="p2-ev" :class="{ 'is-on': selected?.key === e.key }" @click="selKey = e.key">
          <div class="p2-ev-date">
            <span class="p2-note">{{ parts(e.date).wd }}</span>
            <span style="font-size: 24px; font-weight: 600; line-height: 1.1">{{ parts(e.date).day }}</span>
            <span class="p2-note">{{ parts(e.date).mon }}</span>
          </div>
          <div style="flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 6px">
            <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 12px">
              <span v-if="e.game" class="p2-tag">{{ e.game }}</span>
              <span v-if="e.source === 'weekly'" class="p2-tag">Veckoevent</span>
              <span class="p2-chip" :class="e.web ? 'p2-chip--ok' : 'p2-chip--warn'">{{ e.web ? 'På sajten' : e.draft ? 'Utkast' : 'Inte publicerat' }}</span>
              <span v-if="e.portal && e.portal.required" class="p2-chip" :class="e.portal.registered ? 'p2-chip--ok' : 'p2-chip--warn'">{{ e.portal.registered ? 'Portal ✓' : 'Ej i portal' }}</span>
              <span v-else-if="e.portal" class="p2-chip">Ingen portal</span>
            </div>
            <span style="font-size: 16px; font-weight: 600">{{ e.title }}</span>
            <span style="font-size: 13px; color: var(--p2-chip-text)">{{ e.time }}{{ e.endTime ? `–${e.endTime}` : '' }}{{ e.tables.length ? ` · ${e.tables.join(', ')}` : '' }}{{ e.priceKr != null ? ` · ${kr(e.priceKr)}` : '' }}</span>
            <div v-if="e.max != null" style="display: flex; align-items: center; gap: 10px">
              <div aria-hidden="true" style="flex: 1 1 auto; height: 6px; border-radius: 999px; background: var(--p2-line); overflow: hidden"><div :style="{ height: '6px', width: `${pct(e)}%`, background: full(e) ? 'var(--p2-ok)' : 'var(--p2-accent)' }" /></div>
              <span class="p2-mono" style="font-size: 13px; white-space: nowrap">{{ full(e) ? `Fullbokat ${e.booked}/${e.max}` : `${e.booked}/${e.max}` }}</span>
            </div>
          </div>
          <span class="p2-mono" style="flex: none; align-self: flex-start; font-size: 13px; font-weight: 500" :style="{ color: daysTo(e.date) <= 7 && needsAction(e) ? 'var(--p2-warn)' : 'var(--p2-mute)' }">{{ leftText(daysTo(e.date)) }}</span>
        </button>
        <p v-if="data && !shown.length" class="p2-card p2-empty">Inget här just nu.</p>
      </section>

      <aside v-if="selected" class="p2-card p2-card--pad" aria-label="Valt event" style="flex: 2 1 320px">
        <div style="display: flex; flex-direction: column; gap: 4px">
          <span class="p2-eyebrow">{{ parts(selected.date).wd }} {{ parts(selected.date).day }} {{ parts(selected.date).mon }} · {{ selected.time }}{{ selected.tables.length ? ` · ${selected.tables.join(', ')}` : '' }}</span>
          <h2 style="font-size: 22px; font-weight: 600">{{ selected.title }}</h2>
        </div>

        <div v-if="selected.source === 'shopify'" style="display: flex; flex-direction: column; gap: 8px">
          <label class="p2-tick"><input type="checkbox" :checked="selected.web" :disabled="busy || !canEditEvents" @change="setWeb(($event.target as HTMLInputElement).checked)"><span>Publicerat på butiklyktan.se</span></label>
          <template v-if="selected.portal">
            <div class="p2-field">
              <label class="p2-note" for="portal">Portal</label>
              <select id="portal" class="p2-input" style="min-height: 44px; font-size: 14px" :value="selected.portal.name ?? ''" :disabled="busy || !canEditEvents" @change="setPortal({ portalName: ($event.target as HTMLSelectElement).value })">
                <option value="" disabled>Välj portal…</option>
                <option v-for="p in PORTALS" :key="p" :value="p">{{ p }}</option>
              </select>
            </div>
            <label v-if="selected.portal.required" class="p2-tick"><input type="checkbox" :checked="selected.portal.registered" :disabled="busy || !canEditEvents" @change="setPortal({ portalRegistered: ($event.target as HTMLInputElement).checked })"><span>Registrerat i {{ selected.portal.name ?? 'portalen' }}</span></label>
          </template>
          <p v-else class="p2-note">Portalstatus sparas efter migration 0047.</p>
        </div>
        <p v-else class="p2-note">Veckoevent och bordsevent publiceras och styrs under Veckoevent och Bordsbokningar.</p>

        <div v-if="selected.source === 'shopify'" style="display: flex; flex-direction: column; gap: 6px">
          <div style="display: flex; justify-content: space-between; align-items: baseline">
            <h3 style="font-size: 15px; font-weight: 600">Anmälda</h3>
            <span class="p2-mono p2-mute" style="font-size: 13px">{{ selected.booked }}/{{ selected.max }} · {{ checkedCount }} incheckade</span>
          </div>
          <p v-if="loadingAttendees" class="p2-note">Hämtar anmälda…</p>
          <div v-for="a in attendees" :key="a.orderId + (a.variantId ?? '')" style="display: flex; align-items: center; gap: 10px; min-height: 44px; border-bottom: 1px solid var(--p2-line-soft)">
            <span style="flex: 1 1 auto; font-size: 15px">{{ a.customerName ?? a.orderName }}{{ a.quantity > 1 ? ` ×${a.quantity}` : '' }}</span>
            <span class="p2-note" style="color: var(--p2-ok)">Betald</span>
            <button type="button" class="p2-all" :style="a.checkedIn ? { borderColor: 'var(--p2-ok-line)', color: 'var(--p2-ok)', background: 'var(--p2-ok-bg)' } : {}" :disabled="busy || !canEditEvents" @click="toggleCheckin(a)">{{ a.checkedIn ? 'Incheckad ✓' : 'Checka in' }}</button>
          </div>
          <p v-if="!loadingAttendees && !attendees.length" class="p2-note">Inga anmälda än.</p>
        </div>
        <p v-else class="p2-note">Det här eventet har ingen biljettförsäljning.</p>

        <div style="display: flex; flex-wrap: wrap; gap: 8px; padding-top: 6px; border-top: 1px solid var(--p2-line)">
          <a v-if="mailto" :href="mailto" class="p2-btn p2-btn--sm">Mejla deltagare</a>
          <button v-else type="button" class="p2-btn p2-btn--sm" disabled title="Inga e-postadresser att mejla">Mejla deltagare</button>
          <button type="button" class="p2-btn p2-btn--sm" :disabled="busy || !canEditEvents || selected.source !== 'shopify'" @click="copyNext">Kopiera till nästa vecka</button>
          <NuxtLink :to="`/portal-2/bokningar?date=${selected.date}`" class="p2-btn p2-btn--sm" style="border: 0">Se borden</NuxtLink>
          <a v-if="selected.shopifyUrl" :href="selected.shopifyUrl" target="_blank" rel="noopener" class="p2-btn p2-btn--sm" style="border: 0">Öppna i Shopify</a>
        </div>
      </aside>
    </div>
    <dialog v-if="form.open" open class="p2-dlg" aria-label="Nytt event">
      <div class="p2-dlg-box">
        <h2 class="p2-h2">Nytt event</h2>
        <div class="p2-field"><label class="p2-label" for="nt">Titel</label><input id="nt" v-model="form.title" class="p2-input" style="min-height: 44px"></div>
        <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px">
          <div class="p2-field"><label class="p2-label" for="nd">Datum</label><input id="nd" v-model="form.date" type="date" class="p2-input" style="min-height: 44px; font-size: 14px"></div>
          <div class="p2-field"><label class="p2-label" for="ns">Start</label><input id="ns" v-model="form.time" type="time" class="p2-input p2-input--mono" style="min-height: 44px"></div>
          <div class="p2-field"><label class="p2-label" for="ne">Slut</label><input id="ne" v-model="form.endTime" type="time" class="p2-input p2-input--mono" style="min-height: 44px"></div>
        </div>
        <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">
          <div class="p2-field"><label class="p2-label" for="np">Pris (kr)</label><input id="np" v-model="form.priceKr" type="number" min="0" class="p2-input p2-input--mono" style="min-height: 44px"></div>
          <div class="p2-field"><label class="p2-label" for="nq">Platser</label><input id="nq" v-model="form.seats" type="number" min="1" class="p2-input p2-input--mono" style="min-height: 44px"></div>
        </div>
        <div class="p2-field"><label class="p2-label" for="nb">Beskrivning</label><textarea id="nb" v-model="form.description" rows="4" class="p2-input" style="font-size: 15px" /></div>
        <label class="p2-tick"><input v-model="form.publishNow" type="checkbox"><span>Publicera direkt på butiklyktan.se</span></label>
        <div v-if="clashes.events.length || clashes.bookings" class="p2-banner p2-banner--error" role="alert" style="display: flex; flex-direction: column; gap: 4px">
          <strong>Krockar med annat den tiden</strong>
          <span v-for="(c, i) in clashes.events" :key="i">{{ KIND_LABEL[c.kind] }}: {{ c.title }} {{ range(c) }}{{ c.tables.length ? ` · ${c.tables.join(', ')}` : '' }}</span>
          <span v-if="clashes.bookings">{{ clashes.bookings }} bordsbokning{{ clashes.bookings > 1 ? 'ar' : '' }} samma tid.</span>
        </div>
        <p class="p2-note">Eventet skapas som biljettprodukt i Shopify. Bord reserveras under Bordsbokningar.</p>
        <p v-if="form.error" class="p2-banner p2-banner--error" role="alert">{{ form.error }}</p>
        <div style="display: flex; gap: 8px; justify-content: flex-end">
          <button type="button" class="p2-btn p2-btn--sm" @click="form.open = false">Avbryt</button>
          <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="form.busy || !form.title || !form.date" @click="submitNew">{{ form.busy ? 'Skapar…' : 'Skapa event' }}</button>
        </div>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.p2-events { display: flex; flex-direction: column; gap: 22px; }
.p2-cal { border: 1px solid var(--p2-line); border-radius: 16px; padding: 18px 20px; display: flex; flex-direction: column; gap: 12px; background: var(--p2-side); }
.p2-cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
.p2-cal-wd { text-align: center; font-size: 12px; }
.p2-cal-day { font: inherit; text-align: left; display: flex; flex-direction: column; gap: 3px; min-height: 92px; padding: 6px; border-radius: 10px; border: 2px solid var(--p2-line); background: #fff; color: var(--p2-text); cursor: pointer; overflow: hidden; }
.p2-cal-day.is-on { border-color: var(--p2-accent); }
.p2-cal-day.is-past { opacity: 0.55; }
.p2-cal-day.is-today .p2-cal-num { background: var(--p2-accent); color: #fff; }
.p2-cal-num { font-size: 13px; font-weight: 600; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; }
.p2-cal-chip { display: block; font-size: 11px; line-height: 1.3; padding: 1px 6px; border-radius: 6px; background: var(--p2-chip); color: var(--p2-chip-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.p2-cal-chip--sp { background: var(--p2-accent); color: #fff; }
.p2-cal-legend { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 12px; }
.p2-cal-detail { display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; border-radius: 12px; background: #fff; border: 1px solid var(--p2-line); }
.p2-cal-line { display: flex; gap: 10px; align-items: baseline; font-size: 14px; padding: 6px 0; border-bottom: 1px solid var(--p2-line-soft); }
@media (max-width: 700px) { .p2-cal-day { min-height: 64px; } .p2-cal-chip { display: none; } }
.p2-all { font: inherit; font-size: 13px; font-weight: 600; min-height: 36px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--p2-accent); background: #fff; color: var(--p2-accent); cursor: pointer; }
.p2-all:disabled { opacity: 0.55; cursor: not-allowed; }
.p2-ev { font: inherit; text-align: left; display: flex; gap: 16px; align-items: stretch; padding: 14px 16px; border-radius: 14px; border: 2px solid var(--p2-line); background: #fff; color: var(--p2-text); cursor: pointer; }
.p2-ev.is-on { border-color: var(--p2-accent); }
.p2-ev-date { flex: none; width: 58px; display: flex; flex-direction: column; align-items: center; justify-content: center; border-radius: 10px; background: var(--p2-side); padding: 6px 0; }
.p2-tag { padding: 2px 8px; border-radius: 6px; background: var(--p2-chip); color: var(--p2-chip-text); }
.p2-tick { display: flex; align-items: center; gap: 12px; min-height: 44px; padding: 0 14px; border: 1px solid var(--p2-line); border-radius: 10px; }
.p2-tick input { width: 20px; height: 20px; accent-color: var(--p2-ok); margin: 0; }
.p2-dlg { position: fixed; inset: 0; z-index: 50; width: 100%; height: 100%; margin: 0; padding: 16px; border: 0; background: rgba(26, 26, 26, 0.45); display: flex; align-items: center; justify-content: center; }
.p2-dlg-box { background: #fff; border-radius: 16px; padding: 24px; width: min(520px, 100%); max-height: 90vh; overflow: auto; display: flex; flex-direction: column; gap: 14px; color: var(--p2-text); }
</style>
