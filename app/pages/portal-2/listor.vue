<script setup lang="ts">
// Lists with their own settings: pre-orders, league/event sign-ups, waitlists or anything else.
// What differs between lists is only configuration (payment, limits, questions, dates, wording).
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Listor' })

type Field = { key: string, label: string, type: 'text' | 'select' | 'checkbox', options?: string[], required?: boolean }
type ListRow = { id: string, name: string, kind: string, description: string | null, event_date: string | null, closes_at: string | null, uses_payment: boolean, price_kr: number | null, total_cap: number | null, status: string, count: number, waiting: number, paidKr: number }
type ListFull = {
  id: string, name: string, kind: string, description: string | null, event_date: string | null, opens_at: string | null, closes_at: string | null
  uses_payment: boolean, price_kr: number | null, deposit_kr: number, max_per_person: number, total_cap: number | null, waitlist_when_full: boolean
  require_phone: boolean, require_email: boolean, completion_label: string, fields: Field[], status: string
}
type Entry = { id: string, person_name: string, phone: string | null, email: string | null, quantity: number, paid_kr: number, status: 'registered' | 'paid' | 'completed' | 'cancelled' | 'waitlist', answers: Record<string, string | boolean>, note: string | null }

const { canEditProducts } = usePermissions()
const { data, error, refresh } = await useFetch<{ migrated: boolean, lists: ListRow[] }>('/api/portal2/lists')

const selId = ref<string | null>(null)
const list = ref<ListFull | null>(null)
const entries = ref<Entry[]>([])
const showCancelled = ref(false)
const errorText = ref('')
const notice = ref('')
const busy = ref(false)

const KIND_LABEL: Record<string, string> = { preorder: 'Förbokning', signup: 'Anmälan', waitlist: 'Väntelista', custom: 'Egen lista' }
const STATUS_LABEL: Record<string, string> = { open: 'Öppen', closed: 'Stängd', done: 'Klar' }

const load = async (id: string) => {
  const res = await $fetch<{ list: ListFull, entries: Entry[] }>(`/api/portal2/lists/${id}`)
  list.value = res.list
  entries.value = res.entries
}
const select = async (id: string) => {
  selId.value = id
  errorText.value = ''
  notice.value = ''
  await load(id)
}
watch(() => data.value?.lists, async (lists) => {
  if (!selId.value && lists?.length) await select(lists[0]!.id)
}, { immediate: true })
const reloadAll = async () => {
  await refresh()
  if (selId.value) await load(selId.value)
}
const run = async (fn: () => Promise<void>, fallback: string) => {
  busy.value = true
  errorText.value = ''
  try {
    await fn()
  } catch (err: any) {
    errorText.value = err?.data?.statusMessage || fallback
  } finally {
    busy.value = false
  }
}

// --- Derived numbers for the selected list ---
const holding = computed(() => entries.value.filter((e) => ['registered', 'paid', 'completed'].includes(e.status)))
const waiting = computed(() => entries.value.filter((e) => e.status === 'waitlist'))
const count = computed(() => holding.value.reduce((s, e) => s + e.quantity, 0))
const completed = computed(() => holding.value.filter((e) => e.status === 'completed').reduce((s, e) => s + e.quantity, 0))
const paidKr = computed(() => holding.value.reduce((s, e) => s + e.paid_kr, 0))
const totalKr = computed(() => (list.value?.uses_payment && list.value.price_kr != null ? holding.value.reduce((s, e) => s + e.quantity * list.value!.price_kr!, 0) : null))
const left = computed(() => (list.value?.total_cap == null ? null : list.value.total_cap - count.value))
// "Kvar att hämta": only people who hold a place and haven't reached the last step yet (used for the printout).
const pendingOnly = ref(false)
const visible = computed(() => entries.value.filter((e) => pendingOnly.value ? ['registered', 'paid'].includes(e.status) : showCancelled.value || e.status !== 'cancelled'))
const showQty = computed(() => (list.value?.max_per_person ?? 1) > 1)
const kr = (n: number) => `${n.toLocaleString('sv-SE')} kr`
const label = computed(() => list.value?.completion_label || 'Klar')
const owed = (e: Entry) => (list.value?.price_kr == null ? 0 : Math.max(0, list.value.price_kr * e.quantity - e.paid_kr))

const answerText = (e: Entry) =>
  (list.value?.fields ?? []).map((f) => {
    const v = e.answers?.[f.key]
    if (f.type === 'checkbox') return v ? f.label : ''
    return v ? `${f.label}: ${v}` : ''
  }).filter(Boolean).join(' · ')

// Totals per option for every "Val" question: how many are booked in total, how many are
// still waiting to be handed over and how many are already done (counted in pieces, not people).
const breakdown = computed(() =>
  (list.value?.fields ?? []).filter((f) => f.type === 'select' && f.options?.length).map((f) => {
    const rows = (f.options ?? []).map((o) => ({ option: o, total: 0, done: 0 }))
    const none = { option: 'Inget val', total: 0, done: 0 }
    for (const e of holding.value) {
      const v = e.answers?.[f.key]
      const row = rows.find((r) => r.option === v) ?? (v ? (rows.push({ option: String(v), total: 0, done: 0 }), rows[rows.length - 1]!) : none)
      row.total += e.quantity
      if (e.status === 'completed') row.done += e.quantity
    }
    if (none.total) rows.push(none)
    return { key: f.key, label: f.label, rows }
  })
)

const closedByDate = computed(() => Boolean(list.value?.closes_at && data.value && list.value.closes_at < new Date().toISOString().slice(0, 10)))
const canAdd = computed(() => list.value?.status === 'open' && !closedByDate.value)

// --- Quick add ---
const nameInput = ref<HTMLInputElement | null>(null)
const add = reactive({ name: '', phone: '', email: '', qty: 1, pay: 'none' as 'none' | 'deposit' | 'full' | 'custom', custom: '', answers: {} as Record<string, string | boolean> })
const amountFor = () => {
  const price = list.value?.price_kr ?? 0
  if (add.pay === 'deposit') return list.value?.deposit_kr ?? 0
  if (add.pay === 'full') return price * add.qty
  if (add.pay === 'custom') return Number(add.custom) || 0
  return 0
}
const addEntry = () => run(async () => {
  if (!list.value) return
  const res = await $fetch<{ status: string }>(`/api/portal2/lists/${list.value.id}/entries`, { method: 'POST', body: { personName: add.name, phone: add.phone, email: add.email, quantity: add.qty, paidKr: list.value.uses_payment ? amountFor() : 0, answers: add.answers } })
  notice.value = res.status === 'waitlist' ? `${add.name} är full-listad – lades på väntelistan.` : `${add.name} är registrerad.`
  Object.assign(add, { name: '', phone: '', email: '', qty: 1, custom: '', answers: {}, pay: add.pay === 'custom' ? 'none' : add.pay })
  await reloadAll()
  nameInput.value?.focus()
}, 'Kunde inte registrera.')

// --- Entry actions ---
const patchEntry = (e: Entry, body: Record<string, unknown>, confirmText?: string) => run(async () => {
  if (confirmText && !window.confirm(confirmText)) return
  await $fetch(`/api/portal2/lists/entries/${e.id}`, { method: 'PATCH', body })
  await reloadAll()
}, 'Kunde inte ändra raden.')
const markPaid = (e: Entry) => patchEntry(e, { paidKr: (list.value?.price_kr ?? 0) * e.quantity })
const setStatus = (status: string) => run(async () => {
  await $fetch(`/api/portal2/lists/${list.value!.id}`, { method: 'PATCH', body: { status } })
  await reloadAll()
}, 'Kunde inte ändra listan.')
const duplicate = () => run(async () => {
  const res = await $fetch<{ id: string }>(`/api/portal2/lists/${list.value!.id}/duplicate`, { method: 'POST' })
  await refresh()
  await select(res.id)
}, 'Kunde inte kopiera listan.')

// --- Create / edit list ---
const TEMPLATES: Record<string, Partial<typeof blank>> = {
  preorder: { kind: 'preorder', usesPayment: true, depositKr: 0, maxPerPerson: 2, waitlistWhenFull: false, requirePhone: true, completionLabel: 'Hämtad' },
  signup: { kind: 'signup', usesPayment: true, depositKr: 0, maxPerPerson: 1, waitlistWhenFull: true, requirePhone: true, completionLabel: 'Incheckad' },
  waitlist: { kind: 'waitlist', usesPayment: false, maxPerPerson: 1, waitlistWhenFull: false, requirePhone: true, completionLabel: 'Kontaktad' },
  custom: { kind: 'custom', usesPayment: false, maxPerPerson: 1, waitlistWhenFull: false, requirePhone: false, completionLabel: 'Klar' }
}
const blank = { id: '', name: '', kind: 'preorder', description: '', eventDate: '', opensAt: '', closesAt: '', usesPayment: true, priceKr: '' as number | string, depositKr: 0 as number | string, maxPerPerson: 2 as number | string, totalCap: '' as number | string, waitlistWhenFull: false, requirePhone: true, requireEmail: false, completionLabel: 'Hämtad', fields: [] as { label: string, type: string, options: string, required: boolean }[] }
const form = reactive({ open: false, error: '', ...blank })

const openForm = (existing?: ListFull) => {
  form.error = ''
  form.open = true
  if (existing) {
    Object.assign(form, {
      id: existing.id, name: existing.name, kind: existing.kind, description: existing.description ?? '', eventDate: existing.event_date ?? '', opensAt: existing.opens_at ?? '', closesAt: existing.closes_at ?? '',
      usesPayment: existing.uses_payment, priceKr: existing.price_kr ?? '', depositKr: existing.deposit_kr, maxPerPerson: existing.max_per_person, totalCap: existing.total_cap ?? '',
      waitlistWhenFull: existing.waitlist_when_full, requirePhone: existing.require_phone, requireEmail: existing.require_email, completionLabel: existing.completion_label,
      fields: existing.fields.map((f) => ({ label: f.label, type: f.type, options: (f.options ?? []).join(', '), required: Boolean(f.required) }))
    })
  } else {
    Object.assign(form, { ...blank, ...TEMPLATES.preorder, fields: [] })
  }
}
const applyTemplate = (kind: string) => Object.assign(form, TEMPLATES[kind])
const addField = () => { if (form.fields.length < 8) form.fields.push({ label: '', type: 'text', options: '', required: false }) }

const saveForm = async () => {
  busy.value = true
  form.error = ''
  try {
    const body = {
      name: form.name, kind: form.kind, description: form.description, eventDate: form.eventDate, opensAt: form.opensAt, closesAt: form.closesAt,
      usesPayment: form.usesPayment, priceKr: form.usesPayment ? form.priceKr : '', depositKr: form.usesPayment ? form.depositKr : 0,
      maxPerPerson: form.maxPerPerson, totalCap: form.totalCap, waitlistWhenFull: form.waitlistWhenFull, requirePhone: form.requirePhone, requireEmail: form.requireEmail,
      completionLabel: form.completionLabel, fields: form.fields.map((f, i) => ({ key: `f${i + 1}`, label: f.label, type: f.type, options: f.options, required: f.required }))
    }
    if (form.id) {
      await $fetch(`/api/portal2/lists/${form.id}`, { method: 'PATCH', body })
    } else {
      const res = await $fetch<{ id: string }>('/api/portal2/lists', { method: 'POST', body })
      selId.value = res.id
    }
    form.open = false
    await refresh()
    if (selId.value) await load(selId.value)
  } catch (err: any) {
    form.error = err?.data?.statusMessage || 'Kunde inte spara listan.'
  } finally {
    busy.value = false
  }
}

// --- Export / print ---
const printList = () => window.print()
const pendingCount = computed(() => holding.value.filter((e) => e.status !== 'completed').length)
const printPending = async () => {
  pendingOnly.value = true
  await nextTick()
  window.addEventListener('afterprint', () => { pendingOnly.value = false }, { once: true })
  window.print()
}
const csv = () => {
  if (!list.value) return
  const head = ['Nr', 'Namn', 'Telefon', 'E-post', ...(showQty.value ? ['Antal'] : []), ...(list.value.uses_payment ? ['Betalt (kr)'] : []), 'Status', ...list.value.fields.map((f) => f.label)]
  const rows = [head]
  ;[...holding.value, ...waiting.value].forEach((e, i) => rows.push([String(i + 1), e.person_name, e.phone ?? '', e.email ?? '', ...(showQty.value ? [String(e.quantity)] : []), ...(list.value!.uses_payment ? [String(e.paid_kr)] : []), e.status, ...list.value!.fields.map((f) => String(e.answers?.[f.key] ?? ''))]))
  const text = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(';')).join('\n')
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `lista-${list.value.name.replace(/\W+/g, '-').toLowerCase()}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <div class="p2-lists">
    <header class="p2-head p2-noprint">
      <div class="p2-head-text">
        <span class="p2-eyebrow">Förbokningar, anmälningar, väntelistor …</span>
        <h1 class="p2-h1">Listor</h1>
      </div>
      <button type="button" class="p2-btn p2-btn--primary p2-btn--pill" :disabled="!canEditProducts || (data && !data.migrated)" @click="openForm()">+ Ny lista</button>
    </header>

    <p v-if="error" class="p2-banner p2-banner--error p2-noprint" role="alert">Kunde inte hämta listorna.</p>
    <p v-if="data && !data.migrated" class="p2-banner p2-noprint">Listor sparas först när migration 0049 är körd i Supabase.</p>

    <div v-if="data?.migrated" class="p2-split">
      <aside class="p2-noprint" style="flex: 1 1 260px; max-width: 340px; display: flex; flex-direction: column; gap: 10px; min-width: 0">
        <button v-for="l in data.lists" :key="l.id" type="button" class="p2-lcard" :class="{ 'is-on': selId === l.id, 'is-done': l.status !== 'open' }" @click="select(l.id)">
          <span style="display: flex; justify-content: space-between; gap: 8px; align-items: baseline"><span style="font-weight: 600; font-size: 15px">{{ l.name }}</span><span class="p2-chip">{{ KIND_LABEL[l.kind] }}</span></span>
          <span class="p2-note">{{ l.count }}{{ l.total_cap ? ` / ${l.total_cap}` : '' }} st{{ l.waiting ? ` · ${l.waiting} på väntelista` : '' }} · {{ STATUS_LABEL[l.status] }}{{ l.event_date ? ` · ${l.event_date}` : '' }}</span>
          <div v-if="l.total_cap" aria-hidden="true" style="height: 5px; border-radius: 999px; background: var(--p2-line); overflow: hidden"><div :style="{ height: '5px', width: `${Math.min(100, Math.round((l.count / l.total_cap) * 100))}%`, background: l.count >= l.total_cap ? 'var(--p2-ok)' : 'var(--p2-accent)' }" /></div>
        </button>
        <p v-if="!data.lists.length" class="p2-card p2-empty">Inga listor än. Tryck "+ Ny lista".</p>
      </aside>

      <section v-if="list" class="p2-card p2-card--pad" style="flex: 3 1 520px; gap: 18px" aria-label="Vald lista">
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; align-items: flex-start">
          <div style="display: flex; flex-direction: column; gap: 4px; min-width: 0">
            <h2 style="font-size: 24px; font-weight: 600">{{ list.name }}</h2>
            <span v-if="list.description" class="p2-note" style="font-size: 14px">{{ list.description }}</span>
            <span class="p2-note" style="font-size: 14px">
              {{ KIND_LABEL[list.kind] }}{{ list.uses_payment && list.price_kr != null ? ` · ${kr(list.price_kr)}` : '' }}{{ list.uses_payment && list.deposit_kr ? ` (förskott ${kr(list.deposit_kr)})` : '' }}{{ list.max_per_person > 1 ? ` · max ${list.max_per_person} per person` : '' }}{{ list.event_date ? ` · ${list.event_date}` : '' }}{{ list.closes_at ? ` · anmäl senast ${list.closes_at}` : '' }}
            </span>
          </div>
          <div class="p2-noprint" style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center">
            <select class="p2-input" style="width: auto; min-height: 40px; font-size: 14px" :value="list.status" :disabled="busy || !canEditProducts" aria-label="Status" @change="setStatus(($event.target as HTMLSelectElement).value)">
              <option v-for="(l, key) in STATUS_LABEL" :key="key" :value="key">{{ l }}</option>
            </select>
            <button type="button" class="p2-btn p2-btn--sm" :disabled="!canEditProducts" @click="openForm(list)">Inställningar</button>
            <button type="button" class="p2-btn p2-btn--sm" :disabled="busy || !canEditProducts" @click="duplicate">Kopiera lista</button>
          </div>
        </div>

        <div class="p2-stats">
          <div class="p2-st"><span class="p2-note">Anmälda</span><span class="p2-stv">{{ count }}{{ list.total_cap ? ` / ${list.total_cap}` : '' }}</span><span class="p2-note">{{ left === null ? 'ingen gräns' : left > 0 ? `${left} platser kvar` : 'full' }}{{ waiting.length ? ` · ${waiting.length} väntar` : '' }}</span></div>
          <div v-if="list.uses_payment" class="p2-st"><span class="p2-note">Betalt</span><span class="p2-stv">{{ kr(paidKr) }}</span><span class="p2-note">{{ totalKr == null ? '' : `av ${kr(totalKr)}` }}</span></div>
          <div class="p2-st"><span class="p2-note">{{ label }}</span><span class="p2-stv">{{ completed }}</span><span class="p2-note">{{ count - completed }} kvar</span></div>
        </div>

        <div v-for="b in breakdown" :key="b.key" class="p2-brk" :aria-label="`Totalt per ${b.label}`">
          <span class="p2-note" style="font-weight: 600">{{ b.label }} – totalt</span>
          <div class="p2-brk-grid">
            <div v-for="r in b.rows" :key="r.option" class="p2-brk-row">
              <span class="p2-brk-name">{{ r.option }}</span>
              <span class="p2-mono"><strong>{{ r.total - r.done }}</strong> kvar</span>
              <span class="p2-mono p2-mute">{{ r.done }} {{ label.toLowerCase() }} · av {{ r.total }}</span>
            </div>
          </div>
        </div>

        <form v-if="canAdd" class="p2-noprint p2-addbox" @submit.prevent="addEntry">
          <div class="p2-addgrid" :style="{ gridTemplateColumns: showQty ? 'minmax(0, 2fr) minmax(0, 1.4fr) 90px' : 'minmax(0, 2fr) minmax(0, 1.4fr)' }">
            <div class="p2-field"><label class="p2-label" for="an">Namn</label><input id="an" ref="nameInput" v-model="add.name" class="p2-input" style="min-height: 46px" autocomplete="off" required></div>
            <div class="p2-field"><label class="p2-label" for="ap">Telefon{{ list.require_phone ? '' : ' (valfritt)' }}</label><input id="ap" v-model="add.phone" type="tel" class="p2-input p2-input--mono" style="min-height: 46px" autocomplete="off" placeholder="07…"></div>
            <div v-if="showQty" class="p2-field"><label class="p2-label" for="aq">Antal</label><input id="aq" v-model.number="add.qty" type="number" min="1" :max="list.max_per_person" class="p2-input p2-input--mono" style="min-height: 46px"></div>
          </div>
          <div v-if="list.require_email" class="p2-field"><label class="p2-label" for="ae">E-post</label><input id="ae" v-model="add.email" type="email" class="p2-input" style="min-height: 46px" autocomplete="off"></div>
          <div v-if="list.fields.length" class="p2-addgrid" style="grid-template-columns: repeat(auto-fit, minmax(200px, 1fr))">
            <div v-for="f in list.fields" :key="f.key" class="p2-field">
              <label v-if="f.type === 'checkbox'" style="display: flex; gap: 10px; align-items: center; min-height: 46px; font-size: 15px"><input v-model="add.answers[f.key]" type="checkbox" style="width: 20px; height: 20px; accent-color: var(--p2-accent)">{{ f.label }}{{ f.required ? ' *' : '' }}</label>
              <template v-else>
                <label class="p2-label" :for="`f-${f.key}`">{{ f.label }}{{ f.required ? ' *' : '' }}</label>
                <select v-if="f.type === 'select'" :id="`f-${f.key}`" v-model="add.answers[f.key]" class="p2-input" style="min-height: 46px"><option value="">Välj…</option><option v-for="o in f.options" :key="o" :value="o">{{ o }}</option></select>
                <input v-else :id="`f-${f.key}`" v-model="add.answers[f.key]" class="p2-input" style="min-height: 46px" autocomplete="off">
              </template>
            </div>
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 10px; align-items: center">
            <div v-if="list.uses_payment" class="p2-seg p2-seg--sm" role="group" aria-label="Betalning">
              <button type="button" :aria-pressed="add.pay === 'none'" @click="add.pay = 'none'">Ej betalt</button>
              <button v-if="list.deposit_kr" type="button" :aria-pressed="add.pay === 'deposit'" @click="add.pay = 'deposit'">Förskott {{ kr(list.deposit_kr) }}</button>
              <button v-if="list.price_kr != null" type="button" :aria-pressed="add.pay === 'full'" @click="add.pay = 'full'">Hela {{ kr(list.price_kr * add.qty) }}</button>
              <button type="button" :aria-pressed="add.pay === 'custom'" @click="add.pay = 'custom'">Annat belopp</button>
            </div>
            <input v-if="list.uses_payment && add.pay === 'custom'" v-model="add.custom" type="number" min="0" placeholder="kr" aria-label="Belopp" class="p2-input p2-input--mono" style="width: 110px; min-height: 40px">
            <button type="submit" class="p2-btn p2-btn--primary" style="margin-left: auto" :disabled="busy || !canEditProducts || !add.name.trim()">{{ left !== null && left <= 0 && list.waitlist_when_full ? 'Lägg på väntelista' : 'Lägg till' }}</button>
          </div>
          <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}</p>
          <p v-else-if="notice" class="p2-banner" role="status">{{ notice }}</p>
        </form>
        <p v-else class="p2-banner p2-noprint">{{ closedByDate ? `Anmälan stängde ${list.closes_at}.` : `Listan är ${STATUS_LABEL[list.status].toLowerCase()}` }} – inga nya kan läggas till.</p>
        <p v-if="!canAdd && errorText" class="p2-banner p2-banner--error p2-noprint" role="alert">{{ errorText }}</p>

        <p v-if="pendingOnly" class="p2-printonly" style="font-size: 18px; font-weight: 600">Kvar att {{ label.toLowerCase() === 'hämtad' ? 'hämta' : 'göra' }} – {{ list.name }} · {{ new Date().toLocaleDateString('sv-SE') }} · {{ visible.reduce((s, e) => s + e.quantity, 0) }} st / {{ visible.length }} personer</p>
        <div class="p2-table-scroll" style="border: 1px solid var(--p2-line); border-radius: 12px">
          <div style="min-width: 640px">
            <div class="p2-erow p2-ehead"><span>#</span><span>Person</span><span>{{ showQty ? 'Antal' : '' }}</span><span>{{ list.uses_payment ? 'Betalt' : 'Svar' }}</span><span>Status</span><span class="p2-noprint" /></div>
            <div v-for="(e, i) in visible" :key="e.id" class="p2-erow" :class="{ 'is-cancelled': e.status === 'cancelled' }">
              <span class="p2-mono p2-mute">{{ i + 1 }}</span>
              <span style="display: flex; flex-direction: column; min-width: 0"><strong>{{ e.person_name }}</strong><span class="p2-note p2-mono">{{ e.phone || e.email }}</span><span v-if="answerText(e) && list.uses_payment" class="p2-note">{{ answerText(e) }}</span></span>
              <span class="p2-mono">{{ showQty ? e.quantity : '' }}</span>
              <span v-if="list.uses_payment" class="p2-mono" style="font-size: 14px">{{ kr(e.paid_kr) }}<span v-if="owed(e) && e.status !== 'cancelled' && e.status !== 'waitlist'" class="p2-note"> · {{ kr(owed(e)) }} kvar</span></span>
              <span v-else class="p2-note">{{ answerText(e) }}</span>
              <span><span class="p2-chip" :class="e.status === 'paid' || e.status === 'completed' ? 'p2-chip--ok' : e.status === 'cancelled' ? '' : 'p2-chip--warn'">{{ e.status === 'registered' ? 'Anmäld' : e.status === 'paid' ? 'Betald' : e.status === 'completed' ? label : e.status === 'waitlist' ? 'Väntelista' : 'Avbokad' }}</span></span>
              <span class="p2-noprint" style="display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap">
                <template v-if="e.status === 'waitlist'">
                  <button type="button" class="p2-all" :disabled="busy || !canEditProducts" @click="patchEntry(e, { status: 'registered' })">Flytta upp</button>
                  <button type="button" class="p2-all p2-all--danger" :disabled="busy || !canEditProducts" @click="patchEntry(e, { status: 'cancelled' })">Ta bort</button>
                </template>
                <template v-else-if="e.status !== 'cancelled'">
                  <button v-if="list.uses_payment && list.price_kr != null && e.status === 'registered'" type="button" class="p2-all" :disabled="busy || !canEditProducts" @click="markPaid(e)">Betald</button>
                  <button v-if="e.status !== 'completed'" type="button" class="p2-all" :disabled="busy || !canEditProducts" @click="patchEntry(e, { status: 'completed' }, list.uses_payment && owed(e) ? `${e.person_name} har inte betalat hela beloppet. Markera som ${label.toLowerCase()} ändå?` : undefined)">{{ label }}</button>
                  <button v-else type="button" class="p2-all" :disabled="busy || !canEditProducts" @click="patchEntry(e, { status: owed(e) && list.uses_payment ? 'registered' : list.uses_payment ? 'paid' : 'registered' })">Ångra</button>
                  <button type="button" class="p2-all p2-all--danger" :disabled="busy || !canEditProducts" @click="patchEntry(e, { status: 'cancelled' }, `Avboka ${e.person_name}?${list.uses_payment && e.paid_kr ? ' Betalt belopp måste återbetalas manuellt.' : ''}`)">Avboka</button>
                </template>
                <button v-else type="button" class="p2-all" :disabled="busy || !canEditProducts" @click="patchEntry(e, { status: 'registered' })">Återställ</button>
              </span>
            </div>
            <p v-if="!visible.length" class="p2-empty">Ingen på listan än.</p>
          </div>
        </div>

        <div class="p2-noprint" style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center">
          <label style="display: inline-flex; gap: 8px; align-items: center; font-size: 14px"><input v-model="showCancelled" type="checkbox"> Visa avbokade ({{ entries.filter((e) => e.status === 'cancelled').length }})</label>
          <span style="margin-left: auto; display: flex; gap: 8px">
            <button type="button" class="p2-btn p2-btn--sm" :disabled="!holding.length && !waiting.length" @click="csv">Ladda ner CSV</button>
            <button type="button" class="p2-btn p2-btn--sm" :disabled="!pendingCount" @click="printPending">Skriv ut kvar att {{ label.toLowerCase() === 'hämtad' ? 'hämta' : 'avsluta' }}</button>
            <button type="button" class="p2-btn p2-btn--sm" :disabled="!holding.length && !waiting.length" @click="printList">Skriv ut listan</button>
          </span>
        </div>
      </section>
    </div>

    <dialog v-if="form.open" open class="p2-dlg p2-noprint" aria-label="Lista">
      <div class="p2-dlg-box">
        <h2 class="p2-h2">{{ form.id ? 'Inställningar för listan' : 'Ny lista' }}</h2>

        <div v-if="!form.id" class="p2-field">
          <span class="p2-label">Börja från en mall</span>
          <div class="p2-seg p2-seg--sm" role="group" aria-label="Mall" style="flex-wrap: wrap">
            <button v-for="(l, k) in KIND_LABEL" :key="k" type="button" :aria-pressed="form.kind === k" @click="applyTemplate(k)">{{ l }}</button>
          </div>
          <span class="p2-note">Mallen fyller bara i förslag – allt går att ändra nedan.</span>
        </div>

        <div class="p2-field"><label class="p2-label" for="fn">Namn</label><input id="fn" v-model="form.name" class="p2-input" style="min-height: 44px" placeholder="t.ex. Pokémon-liga oktober, eller ETB – Förbokning" required></div>
        <div class="p2-field"><label class="p2-label" for="fx">Beskrivning (valfritt)</label><input id="fx" v-model="form.description" class="p2-input" style="min-height: 44px"></div>

        <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px">
          <div class="p2-field"><label class="p2-label" for="fe">Datum för event/leverans</label><input id="fe" v-model="form.eventDate" type="date" class="p2-input" style="min-height: 44px; font-size: 14px"></div>
          <div class="p2-field"><label class="p2-label" for="fo">Öppnar</label><input id="fo" v-model="form.opensAt" type="date" class="p2-input" style="min-height: 44px; font-size: 14px"></div>
          <div class="p2-field"><label class="p2-label" for="fc2">Anmäl senast</label><input id="fc2" v-model="form.closesAt" type="date" class="p2-input" style="min-height: 44px; font-size: 14px"></div>
        </div>

        <fieldset class="p2-opt">
          <legend>Antal och gränser</legend>
          <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">
            <div class="p2-field"><label class="p2-label" for="fm">Max per person</label><input id="fm" v-model="form.maxPerPerson" type="number" min="1" class="p2-input p2-input--mono" style="min-height: 44px"></div>
            <div class="p2-field"><label class="p2-label" for="ft">Totalt antal platser</label><input id="ft" v-model="form.totalCap" type="number" min="1" class="p2-input p2-input--mono" style="min-height: 44px" placeholder="tomt = obegränsat"></div>
          </div>
          <label class="p2-opt-row"><input v-model="form.waitlistWhenFull" type="checkbox"><span>När listan är full: lägg nya på en väntelista (annars nekas de)</span></label>
        </fieldset>

        <fieldset class="p2-opt">
          <legend>Betalning</legend>
          <label class="p2-opt-row"><input v-model="form.usesPayment" type="checkbox"><span>Ta betalt (visar belopp, betald-status och förskott)</span></label>
          <div v-if="form.usesPayment" style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">
            <div class="p2-field"><label class="p2-label" for="fp">Pris / avgift (kr)</label><input id="fp" v-model="form.priceKr" type="number" min="0" class="p2-input p2-input--mono" style="min-height: 44px"></div>
            <div class="p2-field"><label class="p2-label" for="fd">Förskott (kr)</label><input id="fd" v-model="form.depositKr" type="number" min="0" class="p2-input p2-input--mono" style="min-height: 44px"></div>
          </div>
        </fieldset>

        <fieldset class="p2-opt">
          <legend>Uppgifter och ord</legend>
          <label class="p2-opt-row"><input v-model="form.requirePhone" type="checkbox"><span>Telefonnummer krävs</span></label>
          <label class="p2-opt-row"><input v-model="form.requireEmail" type="checkbox"><span>E-post krävs</span></label>
          <div class="p2-field"><label class="p2-label" for="fl">Ord för sista steget</label><input id="fl" v-model="form.completionLabel" class="p2-input" style="min-height: 44px" list="p2-labels" placeholder="Hämtad, Incheckad, Kontaktad …"><datalist id="p2-labels"><option>Hämtad</option><option>Incheckad</option><option>Kontaktad</option><option>Klar</option></datalist></div>
        </fieldset>

        <fieldset class="p2-opt">
          <legend>Egna frågor (valfritt, högst 8)</legend>
          <div v-for="(f, i) in form.fields" :key="i" style="display: grid; grid-template-columns: minmax(0, 2fr) 120px; gap: 8px; align-items: end">
            <div class="p2-field"><label class="p2-note" :for="`qf${i}`">Fråga</label><input :id="`qf${i}`" v-model="f.label" class="p2-input" style="min-height: 40px; font-size: 14px" placeholder="t.ex. Deck / Format / Storlek"></div>
            <div class="p2-field"><label class="p2-note" :for="`qt${i}`">Typ</label><select :id="`qt${i}`" v-model="f.type" class="p2-input" style="min-height: 40px; font-size: 14px"><option value="text">Text</option><option value="select">Val</option><option value="checkbox">Kryssruta</option></select></div>
            <div v-if="f.type === 'select'" class="p2-field" style="grid-column: 1 / -1"><input v-model="f.options" class="p2-input" style="min-height: 40px; font-size: 14px" placeholder="Alternativ, separerade med komma" aria-label="Alternativ"></div>
            <label class="p2-opt-row" style="grid-column: 1 / -1"><input v-model="f.required" type="checkbox"><span>Måste fyllas i</span><button type="button" class="p2-all p2-all--danger" style="margin-left: auto" @click="form.fields.splice(i, 1)">Ta bort</button></label>
          </div>
          <button type="button" class="p2-btn p2-btn--sm" style="align-self: flex-start" :disabled="form.fields.length >= 8" @click="addField">+ Lägg till fråga</button>
        </fieldset>

        <p v-if="form.error" class="p2-banner p2-banner--error" role="alert">{{ form.error }}</p>
        <div style="display: flex; gap: 8px; justify-content: flex-end">
          <button type="button" class="p2-btn p2-btn--sm" @click="form.open = false">Avbryt</button>
          <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="busy || !form.name.trim()" @click="saveForm">{{ busy ? 'Sparar…' : 'Spara' }}</button>
        </div>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.p2-lists { display: flex; flex-direction: column; gap: 20px; }
.p2-lcard { font: inherit; text-align: left; display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; border: 2px solid var(--p2-line); border-radius: 14px; background: #fff; color: var(--p2-text); cursor: pointer; }
.p2-lcard.is-on { border-color: var(--p2-accent); }
.p2-lcard.is-done { opacity: 0.7; }
.p2-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; }
.p2-st { padding: 12px 14px; border: 1px solid var(--p2-line); border-radius: 12px; display: flex; flex-direction: column; gap: 2px; }
.p2-stv { font-size: 24px; font-weight: 600; }
.p2-brk { display: flex; flex-direction: column; gap: 8px; }
.p2-brk-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 8px; }
.p2-brk-row { display: flex; align-items: baseline; gap: 12px; padding: 10px 14px; border: 1px solid var(--p2-line); border-radius: 12px; }
.p2-brk-name { flex: 1 1 auto; min-width: 0; font-weight: 500; }
.p2-addbox { display: flex; flex-direction: column; gap: 12px; padding: 16px; border-radius: 14px; background: var(--p2-side); border: 1px solid var(--p2-line); }
.p2-addgrid { display: grid; gap: 10px; }
.p2-erow { display: grid; grid-template-columns: 36px minmax(0, 2.2fr) 56px minmax(0, 1.6fr) 110px minmax(0, 2fr); gap: 12px; align-items: center; padding: 10px 16px; border-bottom: 1px solid var(--p2-line-soft); font-size: 15px; }
.p2-ehead { font-size: 12px; color: var(--p2-mute); text-transform: uppercase; letter-spacing: 0.06em; background: var(--p2-side); border-bottom: 1px solid var(--p2-line); }
.p2-erow.is-cancelled { opacity: 0.5; text-decoration: line-through; }
.p2-all { font: inherit; font-size: 13px; font-weight: 600; min-height: 36px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--p2-accent); background: #fff; color: var(--p2-accent); cursor: pointer; }
.p2-all--danger { border-color: var(--p2-input); color: var(--p2-danger); }
.p2-all:disabled { opacity: 0.55; cursor: not-allowed; }
.p2-opt { border: 1px solid var(--p2-line); border-radius: 12px; padding: 12px 14px 14px; margin: 0; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.p2-opt legend { padding: 0 6px; font-size: 14px; font-weight: 600; }
.p2-opt-row { display: flex; gap: 10px; align-items: center; font-size: 14px; min-height: 36px; }
.p2-opt-row input { width: 18px; height: 18px; accent-color: var(--p2-accent); margin: 0; flex: none; }
.p2-dlg { position: fixed; inset: 0; z-index: 50; width: 100%; height: 100%; margin: 0; padding: 16px; border: 0; background: rgba(26, 26, 26, 0.45); display: flex; align-items: center; justify-content: center; }
.p2-dlg-box { background: #fff; border-radius: 16px; padding: 24px; width: min(600px, 100%); max-height: 92vh; overflow: auto; display: flex; flex-direction: column; gap: 14px; color: var(--p2-text); }
</style>
