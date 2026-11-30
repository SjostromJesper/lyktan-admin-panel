<script setup lang="ts">
// Week view with staff actions: new booking, move, cancel and blocking tables.
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Bordsbokningar' })

type Block = {
  id: string, bookingId?: string, blockId?: string, kind: 'member' | 'customer' | 'event' | 'block', eventKind?: 'weekly' | 'oneoff', tableIds: string[]
  start: number, end: number, title: string, partySize?: number, miniatures?: boolean, notes?: string | null
  pending?: boolean, tier?: string | null, daysLeft?: number | null, checkin?: { at: string | null } | null
}
type Day = { date: string, open: number | null, close: number | null, blocks: Block[] }
type Week = { today: string, tables: { id: string, name: string, kind: string, capacity: number }[], days: Day[] }

const route = useRoute()
const router = useRouter()

const date = computed(() => (typeof route.query.date === 'string' ? route.query.date : ''))
const { canEditBookings, canViewMembers } = usePermissions()
const { data, error, status, refresh } = await useFetch<Week>('/api/portal2/bookings', { query: computed(() => ({ date: date.value })), watch: [date] })

const picked = ref<string | null>(null)
const showScanModal = ref(false)
const selectedBlockId = ref<string | null>(null)

// The selected day defaults to today if it is in this week, otherwise Monday.
const day = computed(() => {
  const d = data.value
  if (!d) return null
  return d.days.find((x) => x.date === (picked.value ?? date.value)) ?? d.days.find((x) => x.date === d.today) ?? d.days[0]!
})

const pickDay = (iso: string) => {
  picked.value = iso
  selectedBlockId.value = null
}
const shiftWeek = (weeks: number) => {
  const base = new Date(`${data.value!.days[0]!.date}T12:00:00Z`)
  base.setUTCDate(base.getUTCDate() + weeks * 7)
  picked.value = null
  selectedBlockId.value = null
  router.replace({ query: { date: base.toISOString().slice(0, 10) } })
}

// --- Actions ------------------------------------------------------------------
type Availability = { slotTimes: string[], tables: { id: string, name: string }[], occupiedSlots: { tableId: string, time: string }[] }
type MemberRow = { id: string, first_name: string, last_name: string, expiry_date: string | null }

const dlg = reactive({ kind: '' as '' | 'new' | 'move' | 'cancel' | 'block', date: '', tableId: '', time: '', memberId: '', customer: '', party: 2, note: '', tableIds: [] as string[], end: '', busy: false, error: '' })
const avail = ref<Availability | null>(null)
const members = ref<MemberRow[]>([])
const memberQ = ref('')
const notice = ref('')

const loadAvail = async (date: string) => {
  try {
    avail.value = await $fetch<Availability>('/api/bookings/availability', { query: { date } })
  } catch {
    avail.value = null
  }
}
const isFree = (tableId: string, time: string) => !avail.value?.occupiedSlots.some((o) => o.tableId === tableId && o.time === time)
const freeTimes = computed(() => (avail.value?.slotTimes ?? []).filter((t) => !dlg.tableId || isFree(dlg.tableId, t)))
watch(() => dlg.date, (d) => { if (d && dlg.kind) loadAvail(d) })

const memberHits = computed(() => {
  const q = memberQ.value.trim().toLowerCase()
  if (!q) return []
  return members.value.filter((m) => `${m.first_name} ${m.last_name}`.toLowerCase().includes(q)).slice(0, 6)
})
const pickedMember = computed(() => members.value.find((m) => m.id === dlg.memberId) ?? null)

const openDlg = async (kind: typeof dlg.kind) => {
  Object.assign(dlg, { kind, error: '', busy: false, memberId: '', customer: '', party: 2, note: '', time: '', tableIds: [], end: '', date: day.value?.date ?? '', tableId: data.value?.tables[0]?.id ?? '' })
  memberQ.value = ''
  if (kind === 'move' && sel.value) {
    dlg.tableId = sel.value.tableIds[0] ?? ''
    dlg.time = fmtH(sel.value.start)
  }
  if (kind === 'block') {
    dlg.time = '18:00'
    dlg.end = '22:00'
  }
  if (kind === 'new' && !members.value.length) {
    try { members.value = (await $fetch<{ members: MemberRow[] }>('/api/members')).members } catch { members.value = [] }
  }
  if (kind !== 'cancel' && kind !== 'block') await loadAvail(dlg.date)
}
const closeDlg = () => { dlg.kind = '' }

const submitDlg = async () => {
  dlg.busy = true
  dlg.error = ''
  try {
    if (dlg.kind === 'new') {
      await $fetch('/api/portal2/bookings', { method: 'POST', body: { tableId: dlg.tableId, date: dlg.date, startTime: dlg.time, memberId: dlg.memberId || null, customerName: dlg.customer, partySize: dlg.party } })
      notice.value = 'Bokningen är skapad.'
    } else if (dlg.kind === 'move' && sel.value?.bookingId) {
      await $fetch(`/api/portal2/bookings/${sel.value.bookingId}`, { method: 'PATCH', body: { tableId: dlg.tableId, date: dlg.date, startTime: dlg.time } })
      notice.value = 'Bokningen är flyttad.'
    } else if (dlg.kind === 'cancel' && sel.value?.bookingId) {
      await $fetch(`/api/portal2/bookings/${sel.value.bookingId}`, { method: 'PATCH', body: { status: 'cancelled' } })
      notice.value = 'Bokningen är avbokad.'
      selectedBlockId.value = null
    } else if (dlg.kind === 'block') {
      await $fetch('/api/portal2/blocks', { method: 'POST', body: { tableIds: dlg.tableIds, date: dlg.date, start: dlg.time, end: dlg.end, note: dlg.note } })
      notice.value = 'Borden är spärrade.'
    }
    closeDlg()
    await refresh()
  } catch (err: any) {
    dlg.error = err?.data?.statusMessage || 'Något gick fel – inget har ändrats.'
  } finally {
    dlg.busy = false
  }
}

const removeBlock = async () => {
  if (!sel.value?.blockId || !window.confirm('Ta bort spärren?')) return
  try {
    await $fetch(`/api/portal2/blocks/${sel.value.blockId}`, { method: 'DELETE' })
    selectedBlockId.value = null
    notice.value = 'Spärren är borttagen.'
    await refresh()
  } catch (err: any) {
    notice.value = err?.data?.statusMessage || 'Kunde inte ta bort spärren.'
  }
}

// Member bookings are checked in by scanning the member's QR code.
const clock = (iso: string) => new Date(iso).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' })
const checkinText = (b: Block) => {
  if (!b.checkin) return ''
  if (b.checkin.at) return `Incheckad ${clock(b.checkin.at)}`
  const start = new Date(`${day.value?.date}T${fmtH(b.start)}:00`)
  return start <= new Date() ? 'Ej incheckad' : ''
}

const WD = ['Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör', 'Sön']
const WD_FULL = ['Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag', 'Söndag']
const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december']
const dateOf = (iso: string) => new Date(`${iso}T12:00:00Z`)
const fmtH = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`

// Timeline range: the opening hours, widened to fit evening events.
const range = computed(() => {
  const d = day.value
  const starts = [d?.open ?? 12, ...(d?.blocks ?? []).map((b) => b.start)]
  const ends = [d?.close ?? 20, ...(d?.blocks ?? []).map((b) => b.end)]
  const from = Math.floor(Math.min(...starts))
  const to = Math.ceil(Math.max(...ends))
  return { from, to, hours: Array.from({ length: to - from }, (_, i) => from + i) }
})

const blockStyle = (b: Block, on: boolean) => {
  if (b.kind === 'event') return { background: '#e8edfb', color: '#1e3a8a', borderColor: on ? '#1d4ed8' : '#c7d3f5' }
  if (b.kind === 'block') return { background: '#f4f2ee', color: '#3d3a35', borderColor: on ? '#66625c' : '#e3e0d8' }
  return { background: '#fdeee6', color: '#7a2600', borderColor: on ? '#c43c00' : '#f3c9b3' }
}

const rows = computed(() =>
  (data.value?.tables ?? []).map((t) => ({
    ...t,
    blocks: (day.value?.blocks ?? []).filter((b) => b.tableIds.includes(t.id)).map((b) => ({
      b,
      col: `${2 + Math.round((b.start - range.value.from) * 2)} / ${2 + Math.round((b.end - range.value.from) * 2)}`
    }))
  }))
)

const sel = computed(() => day.value?.blocks.find((b) => b.id === selectedBlockId.value) ?? null)
const selTables = computed(() => {
  if (!sel.value || !data.value) return ''
  return data.value.tables.filter((t) => sel.value!.tableIds.includes(t.id)).map((t) => t.name).join(', ')
})

const free = computed(() => {
  const d = day.value
  if (!d || !data.value) return []
  return data.value.tables.filter((t) => !d.blocks.some((b) => b.tableIds.includes(t.id) && b.end > 18 && b.start < 22)).map((t) => t.name)
})

const bookingCount = (d: Day) => d.blocks.filter((b) => b.kind !== 'event').length
const eventCount = (d: Day) => d.blocks.filter((b) => b.kind === 'event').length
const summary = computed(() => {
  const d = day.value
  if (!d) return ''
  const dt = dateOf(d.date)
  const idx = (dt.getUTCDay() + 6) % 7
  return `${WD_FULL[idx]} ${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]} · ${bookingCount(d)} bokningar · ${eventCount(d)} event`
})
const rangeLabel = computed(() => {
  const days = data.value?.days
  if (!days) return ''
  const a = dateOf(days[0]!.date), b = dateOf(days[6]!.date)
  return `${a.getUTCDate()} ${MONTHS[a.getUTCMonth()].slice(0, 3)} – ${b.getUTCDate()} ${MONTHS[b.getUTCMonth()].slice(0, 3)}`
})
</script>

<template>
  <div class="p2-book">
    <header class="p2-head">
      <div class="p2-head-text">
        <span class="p2-eyebrow">{{ summary }}</span>
        <h1 class="p2-h1">Bordsbokningar</h1>
      </div>
      <div style="display: flex; gap: 10px; flex-wrap: wrap">
        <button v-if="canViewMembers" type="button" class="p2-btn p2-btn--pill" @click="showScanModal = true">Skanna in medlem</button>
        <button type="button" class="p2-btn p2-btn--outline p2-btn--pill" :disabled="!canEditBookings" @click="openDlg('block')">Spärra bord</button>
        <button type="button" class="p2-btn p2-btn--primary p2-btn--pill" :disabled="!canEditBookings" @click="openDlg('new')">+ Ny bokning</button>
      </div>
    </header>

    <p v-if="error" class="p2-banner p2-banner--error" role="alert">Kunde inte hämta bokningarna.</p>
    <p v-if="notice" class="p2-banner" role="status">{{ notice }}</p>

    <div v-if="data" style="display: flex; align-items: center; gap: 8px">
      <button type="button" class="p2-btn p2-btn--sm" aria-label="Föregående vecka" @click="shiftWeek(-1)">←</button>
      <span class="p2-mono" style="font-size: 14px; min-width: 130px; text-align: center">{{ rangeLabel }}</span>
      <button type="button" class="p2-btn p2-btn--sm" aria-label="Nästa vecka" @click="shiftWeek(1)">→</button>
    </div>

    <div v-if="data" role="group" aria-label="Välj dag" class="p2-days">
      <button v-for="(d, i) in data.days" :key="d.date" type="button" class="p2-day" :aria-pressed="day?.date === d.date" @click="pickDay(d.date)">
        <span style="font-size: 13px">{{ WD[i] }}</span>
        <span style="font-size: 20px; font-weight: 600">{{ dateOf(d.date).getUTCDate() }}</span>
        <span class="p2-mono" style="font-size: 11px; opacity: 0.8">{{ d.open == null ? 'stängt' : `${d.blocks.length} st` }}</span>
      </button>
    </div>

    <div class="p2-split" :style="{ opacity: status === 'pending' ? 0.6 : 1 }">
      <section class="p2-card p2-table-scroll" aria-label="Tidslinje per bord" style="flex: 999 1 640px">
        <div v-if="day" :style="{ minWidth: `${Math.max(820, 150 + range.hours.length * 70)}px`, padding: '8px 0 12px' }">
          <div class="p2-tl-row" :style="{ gridTemplateColumns: `150px repeat(${range.hours.length * 2}, minmax(0, 1fr))` }" style="padding: 6px 16px 8px; font-family: var(--p2-mono); font-size: 12px; color: var(--p2-mute)">
            <span />
            <span v-for="h in range.hours" :key="h" style="grid-column: span 2">{{ String(h).padStart(2, '0') }}</span>
          </div>
          <div v-for="t in rows" :key="t.id" class="p2-tl-row" :style="{ gridTemplateColumns: `150px repeat(${range.hours.length * 2}, minmax(0, 1fr))`, gridTemplateRows: '60px' }" style="padding: 4px 16px; align-items: stretch">
            <div style="grid-column: 1; grid-row: 1; display: flex; flex-direction: column; justify-content: center; gap: 2px; padding-right: 10px">
              <span style="font-size: 15px; font-weight: 600">{{ t.name }}</span>
              <span class="p2-note">{{ t.kind === 'rum' ? 'Rum' : 'Bord' }} · {{ t.capacity }} platser</span>
            </div>
            <div aria-hidden="true" :style="{ gridColumn: `2 / ${range.hours.length * 2 + 2}`, gridRow: 1, borderRadius: '10px', background: '#faf9f7', backgroundImage: `repeating-linear-gradient(to right, #ebe8e3 0, #ebe8e3 1px, transparent 1px, transparent ${100 / range.hours.length}%)` }" />
            <button
              v-for="x in t.blocks"
              :key="x.b.id"
              type="button"
              class="p2-block"
              :style="{ gridRow: 1, gridColumn: x.col, ...blockStyle(x.b, x.b.id === selectedBlockId) }"
              @click="selectedBlockId = x.b.id"
            >
              <span class="p2-block-t">{{ x.b.title }}</span>
              <span class="p2-block-s">{{ fmtH(x.b.start) }}–{{ fmtH(x.b.end) }}{{ x.b.kind === 'event' ? ' · event' : x.b.partySize ? ` · ${x.b.partySize} pers` : '' }}{{ checkinText(x.b) ? (x.b.checkin?.at ? ' · ✓ incheckad' : ' · ej incheckad') : '' }}</span>
            </button>
          </div>
          <p v-if="day.open == null && !day.blocks.length" class="p2-empty">Stängt den här dagen.</p>
          <div style="display: flex; gap: 18px; padding: 10px 16px 0; font-size: 13px; color: var(--p2-chip-text)">
            <span class="p2-legend"><span style="background: #fdeee6; border-color: #c43c00" />Bokning</span>
            <span class="p2-legend"><span style="background: #e8edfb; border-color: #1d4ed8" />Event</span>
            <span class="p2-legend"><span style="background: #f4f2ee; border-color: #66625c" />Spärrat</span>
          </div>
        </div>
      </section>

      <aside class="p2-card p2-card--pad" aria-label="Vald bokning" style="flex: 1 1 300px">
        <template v-if="sel">
          <div style="display: flex; flex-direction: column; gap: 4px">
            <span class="p2-chip" :style="sel.kind === 'event' ? { background: '#e8edfb', color: '#1e3a8a' } : sel.kind === 'block' ? { background: '#f4f2ee', color: '#3d3a35' } : { background: '#fdeee6', color: '#7a2600' }" style="align-self: flex-start">
              {{ sel.kind === 'event' ? (sel.eventKind === 'weekly' ? 'Veckoevent' : 'Event') : sel.kind === 'block' ? 'Spärrat' : sel.kind === 'member' ? 'Medlemsbokning' : 'Bokning' }}{{ sel.pending ? ' · väntar på betalning' : '' }}
            </span>
            <h2 style="margin: 4px 0 0; font-size: 22px; font-weight: 600">{{ sel.title }}</h2>
            <span class="p2-mono" style="font-size: 14px; color: var(--p2-chip-text)">{{ fmtH(sel.start) }}–{{ fmtH(sel.end) }}</span>
          </div>
          <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; font-size: 14px">
            <div style="display: flex; flex-direction: column; gap: 2px"><span class="p2-note">Bord</span><span style="font-weight: 500">{{ selTables }}</span></div>
            <div v-if="sel.kind === 'member' || sel.kind === 'customer'" style="display: flex; flex-direction: column; gap: 2px"><span class="p2-note">Spelare</span><span style="font-weight: 500">{{ sel.partySize ?? '–' }}{{ sel.miniatures ? ' · miniatyrer' : '' }}</span></div>
            <div v-if="sel.kind === 'member'" style="display: flex; flex-direction: column; gap: 2px">
              <span class="p2-note">Medlemskap</span>
              <span style="font-weight: 500">{{ sel.tier === 'stort' ? 'Stort' : 'Litet' }} · {{ sel.daysLeft == null ? 'utgång saknas' : sel.daysLeft < 0 ? 'utgånget' : `${sel.daysLeft} dagar kvar` }}</span>
            </div>
            <div v-if="sel.checkin" style="display: flex; flex-direction: column; gap: 2px"><span class="p2-note">Incheckning</span><span style="font-weight: 500">{{ checkinText(sel) || 'Inte börjat än' }}</span></div>
            <div v-if="sel.kind === 'customer'" style="display: flex; flex-direction: column; gap: 2px"><span class="p2-note">Typ</span><span style="font-weight: 500">Ej medlem</span></div>
            <div v-if="sel.notes" style="display: flex; flex-direction: column; gap: 2px; grid-column: 1 / -1"><span class="p2-note">Anteckning</span><span>{{ sel.notes }}</span></div>
          </div>
          <div v-if="sel.kind === 'member'" class="p2-rule">Max 1 aktiv bokning per medlem. Regeln gäller bokningar som personal lägger här. Webshoppens egna bokningsflöde kontrollerar den inte (än).</div>
          <div style="display: flex; flex-wrap: wrap; gap: 8px">
            <template v-if="sel.kind === 'member' || sel.kind === 'customer'">
              <button type="button" class="p2-btn p2-btn--sm" :disabled="!canEditBookings" @click="openDlg('move')">Flytta</button>
              <button type="button" class="p2-btn p2-btn--sm" :disabled="!canEditBookings" style="color: var(--p2-danger); border-color: var(--p2-danger)" @click="openDlg('cancel')">Avboka</button>
            </template>
            <button v-else-if="sel.kind === 'block'" type="button" class="p2-btn p2-btn--sm" :disabled="!canEditBookings" @click="removeBlock">Ta bort spärren</button>
            <NuxtLink v-else-if="sel.kind === 'event'" :to="sel.eventKind === 'weekly' ? '/portal-2/event/veckoevent' : '/portal-2/event'" class="p2-btn p2-btn--sm p2-btn--primary">Öppna eventet</NuxtLink>
          </div>
        </template>
        <div v-else style="display: flex; flex-direction: column; gap: 8px">
          <h2 class="p2-h2">Välj en bokning</h2>
          <span class="p2-note" style="font-size: 14px">Klicka på ett block i tidslinjen för att se detaljer.</span>
        </div>
        <div style="padding-top: 14px; border-top: 1px solid var(--p2-line); display: flex; flex-direction: column; gap: 8px">
          <span style="font-size: 14px; font-weight: 600">Lediga bord kvällen (18–22)</span>
          <span style="font-size: 14px; color: var(--p2-chip-text)">{{ free.length ? free.join(', ') : 'Inga – fullbokat' }}</span>
        </div>
      </aside>
    </div>
    <dialog v-if="dlg.kind" open class="p2-dlg" aria-label="Bokning">
      <div class="p2-dlg-box">
        <h2 class="p2-h2">{{ dlg.kind === 'new' ? 'Ny bokning' : dlg.kind === 'move' ? 'Flytta bokning' : dlg.kind === 'block' ? 'Spärra bord' : 'Avboka bokning' }}</h2>

        <template v-if="dlg.kind === 'cancel'">
          <p style="font-size: 15px">Avboka <strong>{{ sel?.title }}</strong> {{ sel ? `${fmtH(sel.start)}–${fmtH(sel.end)}` : '' }}? Bordet blir ledigt direkt.</p>
        </template>

        <template v-else>
          <div class="p2-field"><label class="p2-label" for="bd">Datum</label><input id="bd" v-model="dlg.date" type="date" class="p2-input" style="min-height: 44px"></div>

          <template v-if="dlg.kind === 'block'">
            <div class="p2-field">
              <span class="p2-label">Bord</span>
              <label v-for="t in data?.tables" :key="t.id" style="display: flex; gap: 10px; align-items: center; min-height: 36px"><input v-model="dlg.tableIds" type="checkbox" :value="t.id" style="width: 18px; height: 18px; accent-color: var(--p2-accent)">{{ t.name }}</label>
            </div>
            <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">
              <div class="p2-field"><label class="p2-label" for="bs">Från</label><input id="bs" v-model="dlg.time" type="time" class="p2-input p2-input--mono" style="min-height: 44px"></div>
              <div class="p2-field"><label class="p2-label" for="be">Till</label><input id="be" v-model="dlg.end" type="time" class="p2-input p2-input--mono" style="min-height: 44px"></div>
            </div>
            <div class="p2-field"><label class="p2-label" for="bn">Orsak (syns inte för kunder)</label><input id="bn" v-model="dlg.note" class="p2-input" style="min-height: 44px" placeholder="t.ex. Terrängbygge"></div>
          </template>

          <template v-else>
            <div class="p2-field">
              <label class="p2-label" for="bt">Bord</label>
              <select id="bt" v-model="dlg.tableId" class="p2-input" style="min-height: 44px"><option v-for="t in data?.tables" :key="t.id" :value="t.id">{{ t.name }}</option></select>
            </div>
            <div class="p2-field">
              <label class="p2-label" for="btime">Starttid</label>
              <select id="btime" v-model="dlg.time" class="p2-input p2-input--mono" style="min-height: 44px"><option value="" disabled>Välj tid</option><option v-for="t in freeTimes" :key="t" :value="t">{{ t }}</option></select>
              <span v-if="avail && !freeTimes.length" class="p2-note">Inga lediga tider på det bordet den dagen.</span>
            </div>
            <template v-if="dlg.kind === 'new'">
              <div class="p2-field">
                <label class="p2-label" for="bm">Medlem</label>
                <input v-if="!pickedMember" id="bm" v-model="memberQ" class="p2-input" style="min-height: 44px" placeholder="Sök medlem (eller fyll i kundnamn nedan)">
                <div v-else style="display: flex; gap: 8px; align-items: center"><span class="p2-chip p2-chip--ok">{{ pickedMember.first_name }} {{ pickedMember.last_name }}</span><button type="button" class="p2-btn p2-btn--sm" @click="dlg.memberId = ''">Byt</button></div>
                <div v-for="m in memberHits" :key="m.id"><button type="button" class="p2-btn p2-btn--sm" style="width: 100%; justify-content: flex-start" @click="dlg.memberId = m.id; memberQ = ''">{{ m.first_name }} {{ m.last_name }}</button></div>
              </div>
              <div v-if="!dlg.memberId" class="p2-field"><label class="p2-label" for="bc">Kundnamn (ej medlem)</label><input id="bc" v-model="dlg.customer" class="p2-input" style="min-height: 44px"></div>
              <div class="p2-field"><label class="p2-label" for="bp">Antal spelare</label><input id="bp" v-model.number="dlg.party" type="number" min="1" max="20" class="p2-input p2-input--mono" style="min-height: 44px"></div>
            </template>
          </template>
        </template>

        <p v-if="dlg.error" class="p2-banner p2-banner--error" role="alert">{{ dlg.error }}</p>
        <div style="display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end">
          <button type="button" class="p2-btn p2-btn--sm" @click="closeDlg">Avbryt</button>
          <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="dlg.busy || (dlg.kind !== 'cancel' && dlg.kind !== 'block' && !dlg.time) || (dlg.kind === 'block' && !dlg.tableIds.length)" @click="submitDlg">
            {{ dlg.busy ? 'Sparar…' : dlg.kind === 'cancel' ? 'Avboka' : dlg.kind === 'move' ? 'Flytta' : dlg.kind === 'block' ? 'Spärra' : 'Skapa bokning' }}
          </button>
        </div>
      </div>
    </dialog>

    <ScanModal v-if="showScanModal" @close="showScanModal = false" @checked-in="refresh()" />
  </div>
</template>

<style scoped>
.p2-book { display: flex; flex-direction: column; gap: 20px; }
.p2-days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 8px; }
.p2-day { font: inherit; display: flex; flex-direction: column; align-items: center; gap: 2px; min-height: 64px; padding: 8px 4px; border-radius: 12px; border: 1px solid var(--p2-line); background: #fff; color: var(--p2-text); cursor: pointer; }
.p2-day[aria-pressed='true'] { background: var(--p2-text); color: #fff; border-color: var(--p2-text); }
.p2-tl-row { display: grid; align-items: center; }
.p2-block { font: inherit; margin: 3px 2px; padding: 6px 10px; border-radius: 9px; border: 2px solid; text-align: left; cursor: pointer; display: flex; flex-direction: column; justify-content: center; gap: 1px; overflow: hidden; min-width: 0; }
.p2-block-t { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.p2-block-s { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: 0.85; }
.p2-legend { display: inline-flex; align-items: center; gap: 6px; }
.p2-legend span { width: 12px; height: 12px; border-radius: 4px; border: 1px solid; display: inline-block; }
.p2-rule { padding: 12px 14px; border-radius: 12px; background: var(--p2-side); font-size: 13px; color: var(--p2-chip-text); }
.p2-dlg { position: fixed; inset: 0; z-index: 50; width: 100%; height: 100%; margin: 0; padding: 16px; border: 0; background: rgba(26, 26, 26, 0.45); display: flex; align-items: center; justify-content: center; }
.p2-dlg-box { background: #fff; border-radius: 16px; padding: 24px; width: min(480px, 100%); max-height: 90vh; overflow: auto; display: flex; flex-direction: column; gap: 14px; color: var(--p2-text); }
</style>
