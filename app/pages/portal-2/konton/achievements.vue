<script setup lang="ts">
// Achievements: lägg till och ta bort, lås dem till ett visst tillfälle, koppla dem till QR-koder
// och dela ut dem för hand. Kunderna ser dem på kontosidan på butiklyktan.se.
import QRCode from 'qrcode'

definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Achievements' })

type Code = { id: string, code: string, label: string, validFrom: string | null, validUntil: string | null, maxUses: number | null, uses: number, active: boolean }
type Ach = {
  id: string, key: string | null, name: string, description: string, kind: 'auto' | 'manual' | 'qr', ruleType: string | null, ruleThreshold: number | null, ruleSkillId: string | null
  filterType: 'product' | 'collection' | 'type' | 'tag' | 'title' | null, filterValue: string | null, filterLabel: string | null, ruleMeasure: 'units' | 'kr'
  rewardXp: number, rewardSkillId: string | null, hidden: boolean, availableFrom: string | null, availableUntil: string | null, maxAwards: number | null, active: boolean, awarded: number, codes: Code[]
}
type Award = { memberId: string, name: string, email: string | null, source: string, awardedBy: string | null, note: string | null, awardedAt: string }
type Member = { id: string, first_name: string, last_name: string, email: string | null }

const { canEditMembers } = usePermissions()
const shopUrl = String(useRuntimeConfig().public.shopUrl || 'https://butiklyktan.se').replace(/\/$/, '')

const { data, error, refresh } = await useFetch<{ migrated: boolean, achievements: Ach[], skills: { id: string, name: string, active: boolean }[] }>('/api/portal2/konton/achievements')
const list = computed(() => data.value?.achievements ?? [])
const skills = computed(() => data.value?.skills ?? [])

const selId = ref<string | null>(null)
const sel = computed(() => list.value.find((a) => a.id === selId.value) ?? list.value[0] ?? null)
const busy = ref(false)
const errorText = ref('')
const notice = ref('')

const RULES: Record<string, { label: string, unit: string, skill: 'optional' | 'required' | 'none', threshold: boolean }> = {
  account: { label: 'Skapar ett konto', unit: '', skill: 'none', threshold: false },
  purchases: { label: 'Antal köp', unit: 'köp', skill: 'none', threshold: true },
  events: { label: 'Antal event', unit: 'event', skill: 'optional', threshold: true },
  event_skills: { label: 'Event i olika spel', unit: 'olika spel', skill: 'none', threshold: true },
  wins: { label: 'Antal vinster', unit: 'vinster', skill: 'optional', threshold: true },
  level: { label: 'Kontots level', unit: '', skill: 'none', threshold: true },
  skill_level: { label: 'Level i ett spel', unit: '', skill: 'required', threshold: true },
  membership_years: { label: 'År som medlem', unit: 'år', skill: 'none', threshold: true },
  purchased: { label: 'Köper en produkt eller kategori', unit: 'st', skill: 'none', threshold: true }
}
const FILTER_LABEL = { product: 'Produkt', collection: 'Kategori', type: 'Produkttyp', tag: 'Tagg', title: 'Namn innehåller' } as const
const KIND_LABEL = { auto: 'Automatisk', manual: 'Personal delar ut', qr: 'QR-kod' } as const

const skillName = (id: string | null) => skills.value.find((s) => s.id === id)?.name ?? id ?? ''
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' }) : '')
const ruleText = (a: Ach) => {
  if (a.kind !== 'auto' || !a.ruleType) return ''
  const r = RULES[a.ruleType]!
  const game = a.ruleSkillId ? ` i ${skillName(a.ruleSkillId)}` : ''
  if (a.ruleType === 'account') return 'Delas ut när kunden skapar sitt konto.'
  if (a.ruleType === 'purchased') return `Delas ut när kunden har köpt ${(a.ruleThreshold ?? 0).toLocaleString('sv-SE')} ${a.ruleMeasure === 'kr' ? 'kr' : 'st'} av ${a.filterLabel || a.filterValue} (${a.filterType ? FILTER_LABEL[a.filterType].toLowerCase() : ''}). Räknas från köp efter att systemet började spara dem.`
  if (a.ruleType === 'level') return `Delas ut när kontots level når ${a.ruleThreshold}.`
  if (a.ruleType === 'skill_level') return `Delas ut när kunden når level ${a.ruleThreshold} i ${skillName(a.ruleSkillId)}.`
  return `Delas ut när kunden har ${a.ruleThreshold} ${r.unit}${game}.`
}
const windowText = (a: Ach) => {
  if (!a.availableFrom && !a.availableUntil) return ''
  return `Går bara att få ${a.availableFrom ? `från ${fmtDate(a.availableFrom)}` : ''}${a.availableFrom && a.availableUntil ? ' ' : ''}${a.availableUntil ? `till ${fmtDate(a.availableUntil)}` : ''}.`
}
const rewardText = (a: Ach) => (a.rewardXp > 0 ? `+${a.rewardXp} XP ${a.rewardSkillId ? `i ${skillName(a.rewardSkillId)}` : 'till kontots level'}` : 'Ingen XP')

const run = async (fn: () => Promise<void>, fallback: string) => {
  busy.value = true; errorText.value = ''; notice.value = ''
  try { await fn() } catch (err: any) { errorText.value = err?.data?.statusMessage || fallback } finally { busy.value = false }
}

// --- Skapa / ändra -------------------------------------------------------------------------
const toLocalInput = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
const toIso = (local: string) => (local ? new Date(local).toISOString() : '')

const blank = () => ({ id: '', name: '', description: '', kind: 'manual' as Ach['kind'], ruleType: 'purchases', ruleThreshold: 1 as number | string, ruleSkillId: '', filterType: 'product' as 'product' | 'collection' | 'type' | 'tag' | 'title', filterValue: '', filterLabel: '', ruleMeasure: 'units' as 'units' | 'kr', rewardXp: 0 as number | string, rewardSkillId: '', hidden: false, active: true, availableFrom: '', availableUntil: '', maxAwards: '' as number | string })
const form = reactive({ open: false, error: '', ...blank() })
const openForm = (a?: Ach) => {
  Object.assign(form, blank(), { open: true, error: '' })
  if (a) Object.assign(form, { id: a.id, name: a.name, description: a.description, kind: a.kind, ruleType: a.ruleType ?? 'purchases', ruleThreshold: a.ruleThreshold ?? 1, ruleSkillId: a.ruleSkillId ?? '', filterType: a.filterType ?? 'product', filterValue: a.filterValue ?? '', filterLabel: a.filterLabel ?? '', ruleMeasure: a.ruleMeasure ?? 'units', rewardXp: a.rewardXp, rewardSkillId: a.rewardSkillId ?? '', hidden: a.hidden, active: a.active, availableFrom: toLocalInput(a.availableFrom), availableUntil: toLocalInput(a.availableUntil), maxAwards: a.maxAwards ?? '' })
}
const rule = computed(() => RULES[form.ruleType]!)

// --- Kategorier och produkter från Shopify (för regeln "Köper en produkt eller kategori") ---
type ShopProduct = { id: string, title: string, status: string, storeOnly?: boolean }
const shop = reactive({ loaded: false, collections: [] as { handle: string, title: string }[], productTypes: [] as string[], tags: [] as string[], results: [] as ShopProduct[], total: 0, q: '', error: '', quiet: false })
const loadShopOptions = async () => {
  if (shop.loaded) return
  try { Object.assign(shop, await $fetch('/api/portal2/konton/shop-options'), { loaded: true, error: '' }) } catch { shop.error = 'Kunde inte hämta kategorier från Shopify.' }
}
watch(() => [form.open, form.kind, form.ruleType], () => { if (form.open && form.kind === 'auto' && form.ruleType === 'purchased') loadShopOptions() })
let searchTimer: ReturnType<typeof setTimeout> | undefined
const searchProducts = async (q: string) => {
  try {
    const res = await $fetch<{ products: ShopProduct[], total: number }>('/api/portal2/konton/shop-products', { query: { q: q.trim() } })
    shop.results = res.products
    shop.total = res.total
    shop.error = ''
  } catch { shop.error = 'Kunde inte hämta produkter från Shopify.' }
}
watch(() => shop.q, (q) => {
  clearTimeout(searchTimer)
  // När fältet töms efter ett val ska listan förbli stängd.
  if (shop.quiet) { shop.quiet = false; return }
  searchTimer = setTimeout(() => searchProducts(q), 250)
})
const pickProduct = (p: ShopProduct) => {
  form.filterValue = p.id; form.filterLabel = p.title
  clearTimeout(searchTimer)
  shop.results = []
  if (shop.q !== '') { shop.quiet = true; shop.q = '' }
}
const setFilterType = (t: typeof form.filterType) => { form.filterType = t; form.filterValue = ''; form.filterLabel = ''; clearTimeout(searchTimer); shop.results = []; if (shop.q !== '') { shop.quiet = true; shop.q = '' } }
const filterLabelFor = () => (form.filterType === 'collection' ? shop.collections.find((c) => c.handle === form.filterValue)?.title : form.filterType === 'product' ? form.filterLabel : form.filterValue) || form.filterValue
const saveForm = () => run(async () => {
  form.error = ''
  const body = {
    name: form.name, description: form.description, kind: form.kind, ruleType: form.kind === 'auto' ? form.ruleType : '', ruleThreshold: form.ruleThreshold, ruleSkillId: form.ruleSkillId,
    filterType: form.filterType, filterValue: form.filterValue, filterLabel: filterLabelFor(), ruleMeasure: form.ruleMeasure,
    rewardXp: Number(form.rewardXp) || 0, rewardSkillId: form.rewardSkillId, hidden: form.hidden, active: form.active, availableFrom: toIso(form.availableFrom), availableUntil: toIso(form.availableUntil), maxAwards: form.maxAwards
  }
  try {
    if (form.id) { await $fetch(`/api/portal2/konton/achievements/${form.id}`, { method: 'PATCH', body }); selId.value = form.id } else { selId.value = (await $fetch<{ id: string }>('/api/portal2/konton/achievements', { method: 'POST', body })).id }
    form.open = false
    await refresh()
  } catch (err: any) { form.error = err?.data?.statusMessage || 'Kunde inte spara.' }
}, 'Kunde inte spara.')

const toggleActive = (a: Ach) => run(async () => { await $fetch(`/api/portal2/konton/achievements/${a.id}`, { method: 'PATCH', body: { active: !a.active } }); await refresh() }, 'Kunde inte ändra.')
const removeAch = (a: Ach) => run(async () => {
  if (!window.confirm(`Ta bort "${a.name}"?${a.awarded ? ` Den är utdelad till ${a.awarded} st. De förlorar den och dess belöns-XP.` : ''} Det går inte att ångra. (Vill du bara pausa den kan du stänga av den i stället.)`)) return
  await $fetch(`/api/portal2/konton/achievements/${a.id}`, { method: 'DELETE' })
  selId.value = null
  await refresh()
}, 'Kunde inte ta bort.')

// --- QR-koder -----------------------------------------------------------------------------
const codeForm = reactive({ open: false, label: '', validFrom: '', validUntil: '', maxUses: '' as number | string, error: '' })
const openCodeForm = () => Object.assign(codeForm, { open: true, label: '', validFrom: '', validUntil: '', maxUses: '', error: '' })
const saveCode = () => run(async () => {
  codeForm.error = ''
  try {
    await $fetch(`/api/portal2/konton/achievements/${sel.value!.id}/codes`, { method: 'POST', body: { label: codeForm.label, validFrom: toIso(codeForm.validFrom), validUntil: toIso(codeForm.validUntil), maxUses: codeForm.maxUses } })
    codeForm.open = false
    await refresh()
  } catch (err: any) { codeForm.error = err?.data?.statusMessage || 'Kunde inte skapa koden.' }
}, 'Kunde inte skapa koden.')
const toggleCode = (c: Code) => run(async () => { await $fetch(`/api/portal2/konton/codes/${c.id}`, { method: 'PATCH', body: { active: !c.active } }); await refresh() }, 'Kunde inte ändra koden.')
const removeCode = (c: Code) => run(async () => {
  if (!window.confirm(`Ta bort QR-koden${c.label ? ` "${c.label}"` : ''}? Den som redan hämtat achievementen behåller den, men koden slutar fungera.`)) return
  await $fetch(`/api/portal2/konton/codes/${c.id}`, { method: 'DELETE' })
  await refresh()
}, 'Kunde inte ta bort koden.')

const qr = reactive({ open: false, svg: '', url: '', title: '', label: '' })
const showQr = async (a: Ach, c: Code) => {
  const url = `${shopUrl}/a/${c.code}`
  Object.assign(qr, { open: true, url, title: a.name, label: c.label, svg: await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) })
}
const printQr = () => window.print()
const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); notice.value = 'Länken är kopierad.' } catch { errorText.value = 'Kunde inte kopiera.' } }
const codeState = (c: Code) => {
  const now = Date.now()
  if (!c.active) return 'Av'
  if (c.validFrom && now < new Date(c.validFrom).getTime()) return 'Inte öppen än'
  if (c.validUntil && now > new Date(c.validUntil).getTime()) return 'Utgången'
  if (c.maxUses !== null && c.uses >= c.maxUses) return 'Slut'
  return 'Öppen'
}

// --- Utdelade + manuell utdelning ------------------------------------------------------------
const awards = ref<Award[]>([])
const members = ref<Member[]>([])
const award = reactive({ memberId: '', note: '' })
const loadAwards = async () => {
  awards.value = []
  if (!sel.value) return
  try { awards.value = (await $fetch<{ awards: Award[] }>(`/api/portal2/konton/achievements/${sel.value.id}/awards`)).awards } catch { awards.value = [] }
}
watch(() => sel.value?.id, loadAwards, { immediate: true })
onMounted(async () => { try { members.value = (await $fetch<{ members: Member[] }>('/api/members')).members } catch { members.value = [] } })
const memberLabel = (m: Member) => `${`${m.first_name} ${m.last_name}`.trim() || '(namnlös)'}${m.email ? ` · ${m.email}` : ''}`
const sortedMembers = computed(() => [...members.value].filter((m) => !awards.value.some((a) => a.memberId === m.id)).sort((a, b) => memberLabel(a).localeCompare(memberLabel(b), 'sv')))
const giveAward = () => run(async () => {
  await $fetch(`/api/portal2/konton/achievements/${sel.value!.id}/awards`, { method: 'POST', body: { memberId: award.memberId, note: award.note } })
  Object.assign(award, { memberId: '', note: '' })
  notice.value = 'Achievementen är utdelad.'
  await Promise.all([refresh(), loadAwards()])
}, 'Kunde inte dela ut.')
const revoke = (a: Award) => run(async () => {
  if (!window.confirm(`Ta tillbaka achievementen från ${a.name}? Belöns-XP tas också bort.`)) return
  await $fetch(`/api/portal2/konton/achievements/${sel.value!.id}/awards/${a.memberId}`, { method: 'DELETE' })
  await Promise.all([refresh(), loadAwards()])
}, 'Kunde inte ta tillbaka.')
const SOURCE = { auto: 'Automatiskt', manual: 'Personal', qr: 'QR-kod' } as Record<string, string>
</script>

<template>
  <div class="p2-ach">
    <header class="p2-head p2-noprint">
      <div class="p2-head-text">
        <span class="p2-eyebrow">Konton</span>
        <h1 class="p2-h1">Achievements</h1>
      </div>
      <button type="button" class="p2-btn p2-btn--primary p2-btn--pill" :disabled="!canEditMembers || (data && !data.migrated)" @click="openForm()">+ Ny achievement</button>
    </header>

    <p v-if="error" class="p2-banner p2-banner--error p2-noprint" role="alert">Kunde inte hämta achievements.</p>
    <p v-if="data && !data.migrated" class="p2-banner p2-noprint">Achievements sparas först när migration 0055 är körd i Supabase.</p>
    <p v-if="errorText" class="p2-banner p2-banner--error p2-noprint" role="alert">{{ errorText }}</p>
    <p v-if="notice" class="p2-banner p2-noprint" role="status">{{ notice }}</p>

    <div v-if="data?.migrated" class="p2-split p2-noprint">
      <aside style="flex: 1 1 230px; max-width: 300px; display: flex; flex-direction: column; gap: 10px; min-width: 0">
        <button v-for="a in list" :key="a.id" type="button" class="p2-lcard" :class="{ 'is-on': sel?.id === a.id, 'is-off': !a.active }" @click="selId = a.id">
          <span style="display: flex; justify-content: space-between; gap: 8px; align-items: baseline"><span style="font-weight: 600; font-size: 15px">{{ a.name }}</span><span class="p2-chip">{{ KIND_LABEL[a.kind] }}</span></span>
          <span class="p2-note">{{ a.awarded }} utdelade{{ a.availableUntil || a.availableFrom ? ' · tillfällig' : '' }}{{ a.hidden ? ' · dold' : '' }}{{ a.active ? '' : ' · av' }}</span>
        </button>
        <p v-if="!list.length" class="p2-card p2-empty">Inga achievements än. Tryck "+ Ny achievement".</p>
      </aside>

      <section v-if="sel" class="p2-card p2-card--pad" style="flex: 3 1 440px; gap: 18px" aria-label="Vald achievement">
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; align-items: flex-start">
          <div style="display: flex; flex-direction: column; gap: 6px; min-width: 0">
            <h2 style="font-size: 24px; font-weight: 600">{{ sel.name }}</h2>
            <span v-if="sel.description" class="p2-note" style="font-size: 14px">{{ sel.description }}</span>
            <div style="display: flex; flex-wrap: wrap; gap: 6px">
              <span class="p2-chip">{{ KIND_LABEL[sel.kind] }}</span>
              <span class="p2-chip" :class="sel.active ? 'p2-chip--ok' : 'p2-chip--warn'">{{ sel.active ? 'På' : 'Av' }}</span>
              <span v-if="sel.hidden" class="p2-chip">Dold tills upplåst</span>
              <span v-if="sel.availableFrom || sel.availableUntil" class="p2-chip p2-chip--warn">Tillfällig</span>
            </div>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap">
            <button type="button" class="p2-btn p2-btn--sm" :disabled="busy || !canEditMembers" @click="openForm(sel)">Ändra</button>
            <button type="button" class="p2-btn p2-btn--sm" :disabled="busy || !canEditMembers" @click="toggleActive(sel)">{{ sel.active ? 'Stäng av' : 'Slå på' }}</button>
            <button type="button" class="p2-all p2-all--danger" :disabled="busy || !canEditMembers" @click="removeAch(sel)">Ta bort</button>
          </div>
        </div>

        <div class="p2-stats">
          <div class="p2-st"><span class="p2-note">Så får man den</span><span style="font-size: 15px; font-weight: 600">{{ KIND_LABEL[sel.kind] }}</span><span class="p2-note">{{ sel.kind === 'auto' ? ruleText(sel) : sel.kind === 'qr' ? 'Kunden skannar en QR-kod.' : 'Bara personalen delar ut den, nedan.' }}</span></div>
          <div class="p2-st"><span class="p2-note">Belöning</span><span style="font-size: 15px; font-weight: 600">{{ rewardText(sel) }}</span><span class="p2-note">När den delas ut</span></div>
          <div class="p2-st"><span class="p2-note">Utdelade</span><span class="p2-stv">{{ sel.awarded }}{{ sel.maxAwards ? ` / ${sel.maxAwards}` : '' }}</span><span class="p2-note">{{ windowText(sel) || 'Ingen tidsgräns' }}</span></div>
        </div>

        <div v-if="sel.kind === 'qr'" style="display: flex; flex-direction: column; gap: 8px">
          <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 8px">
            <h3 style="font-size: 16px; font-weight: 600">QR-koder</h3>
            <button type="button" class="p2-btn p2-btn--sm" :disabled="busy || !canEditMembers" @click="openCodeForm">+ Ny QR-kod</button>
          </div>
          <p class="p2-note" style="font-size: 14px">Varje kod är en egen länk (till exempel en per eventkväll). Kunden skannar med mobilkameran, loggar in och får achievementen. Kodens eget fönster och max antal gäller utöver achievementens.</p>
          <div v-for="c in sel.codes" :key="c.id" class="p2-codeRow">
            <div style="display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto">
              <span style="font-weight: 600">{{ c.label || 'Utan namn' }} <span class="p2-chip" :class="codeState(c) === 'Öppen' ? 'p2-chip--ok' : 'p2-chip--warn'">{{ codeState(c) }}</span></span>
              <span class="p2-note">{{ c.uses }}{{ c.maxUses ? ` / ${c.maxUses}` : '' }} hämtade{{ c.validFrom ? ` · från ${fmtDate(c.validFrom)}` : '' }}{{ c.validUntil ? ` · till ${fmtDate(c.validUntil)}` : '' }}</span>
            </div>
            <div style="display: flex; gap: 6px; flex-wrap: wrap">
              <button type="button" class="p2-all" @click="showQr(sel, c)">Visa QR</button>
              <button type="button" class="p2-all" :disabled="busy || !canEditMembers" @click="toggleCode(c)">{{ c.active ? 'Stäng av' : 'Slå på' }}</button>
              <button type="button" class="p2-all p2-all--danger" :disabled="busy || !canEditMembers" @click="removeCode(c)">Ta bort</button>
            </div>
          </div>
          <p v-if="!sel.codes.length" class="p2-note">Inga QR-koder än. Skapa en för att kunna dela ut achievementen.</p>
        </div>

        <div style="display: flex; flex-direction: column; gap: 8px">
          <h3 style="font-size: 16px; font-weight: 600">Dela ut för hand</h3>
          <form class="p2-awardRow" @submit.prevent="giveAward">
            <select v-model="award.memberId" class="p2-input" style="min-height: 44px" aria-label="Medlem" :disabled="!canEditMembers">
              <option value="">Välj medlem…</option>
              <option v-for="m in sortedMembers" :key="m.id" :value="m.id">{{ memberLabel(m) }}</option>
            </select>
            <input v-model="award.note" class="p2-input" style="min-height: 44px" placeholder="Anteckning (valfritt)" aria-label="Anteckning" maxlength="200">
            <button type="submit" class="p2-btn p2-btn--primary p2-btn--sm" :disabled="busy || !award.memberId || !canEditMembers">Dela ut</button>
          </form>
        </div>

        <div style="display: flex; flex-direction: column; gap: 6px">
          <h3 style="font-size: 16px; font-weight: 600">Har fått den ({{ awards.length }})</h3>
          <div v-for="a in awards" :key="a.memberId" class="p2-awRow">
            <span style="flex: 1 1 auto; min-width: 0"><strong>{{ a.name }}</strong><span class="p2-note"> · {{ SOURCE[a.source] ?? a.source }}{{ a.awardedBy ? ` (${a.awardedBy})` : '' }}{{ a.note ? ` · ${a.note}` : '' }}</span></span>
            <span class="p2-note">{{ fmtDate(a.awardedAt) }}</span>
            <button type="button" class="p2-all p2-all--danger" :disabled="busy || !canEditMembers" @click="revoke(a)">Ta tillbaka</button>
          </div>
          <p v-if="!awards.length" class="p2-note">Ingen har fått den än.</p>
        </div>
      </section>
    </div>

    <!-- Skapa / ändra -->
    <dialog v-if="form.open" open class="p2-dlg p2-noprint" aria-label="Achievement">
      <div class="p2-dlg-box">
        <h2 class="p2-h2">{{ form.id ? 'Ändra achievement' : 'Ny achievement' }}</h2>
        <div class="p2-field"><label class="p2-label" for="an">Namn</label><input id="an" v-model="form.name" class="p2-input" style="min-height: 44px" maxlength="80"></div>
        <div class="p2-field"><label class="p2-label" for="ad">Beskrivning (kunden ser den)</label><input id="ad" v-model="form.description" class="p2-input" style="min-height: 44px" maxlength="200" placeholder="t.ex. Vinn Nexus Night i november"></div>

        <div class="p2-field">
          <span class="p2-label">Hur får man den?</span>
          <div class="p2-seg" role="group" aria-label="Typ">
            <button v-for="(l, k) in KIND_LABEL" :key="k" type="button" :aria-pressed="form.kind === k" @click="form.kind = k as Ach['kind']">{{ l }}</button>
          </div>
          <span v-if="form.kind === 'manual'" class="p2-note" style="font-size: 13px">Vill du att den delas ut automatiskt, till exempel när någon köpt 1000 Monster? Välj Automatisk och sedan regeln "Köper en produkt eller kategori".</span>
        </div>

        <fieldset v-if="form.kind === 'auto'" class="p2-opt">
          <legend>Regel</legend>
          <div class="p2-field"><label class="p2-note" for="ar">Delas ut när…</label><select id="ar" v-model="form.ruleType" class="p2-input" style="min-height: 44px"><option v-for="(r, k) in RULES" :key="k" :value="k">{{ r.label }}</option></select></div>
          <template v-if="form.ruleType === 'purchased'">
            <div class="p2-field">
              <span class="p2-note">Vad ska räknas?</span>
              <div class="p2-seg p2-seg--sm" role="group" aria-label="Vad ska räknas">
                <button v-for="(l, t) in FILTER_LABEL" :key="t" type="button" :aria-pressed="form.filterType === t" @click="setFilterType(t as typeof form.filterType)">{{ l }}</button>
              </div>
            </div>
            <div v-if="form.filterType === 'product'" class="p2-field">
              <label class="p2-note" for="fp">Välj produkt från Shopify</label>
              <input id="fp" v-model="shop.q" class="p2-input" style="min-height: 44px" placeholder="Klicka för att se alla produkter, eller skriv t.ex. Monster" autocomplete="off" @focus="searchProducts(shop.q)">
              <div v-if="shop.results.length" class="p2-pickList" role="listbox">
                <button v-for="p in shop.results" :key="p.id" type="button" role="option" class="p2-pick" @click="pickProduct(p)">{{ p.title }}<span class="p2-note">{{ [p.storeOnly ? 'bara i butik' : '', p.status === 'ACTIVE' ? '' : 'utkast'].filter(Boolean).map((t) => ` (${t})`).join('') }}</span></button>
                <span v-if="shop.total > shop.results.length" class="p2-note" style="padding: 8px 12px">Visar {{ shop.results.length }} av {{ shop.total }} – skriv för att snäva in.</span>
              </div>
              <span v-else-if="shop.q.trim()" class="p2-note" style="font-size: 13px">Ingen produkt i Shopify heter så. Lägg till den under Produkter (som "Säljs bara i butik" om den bara finns i butiken), eller välj "Namn" ovan för att räkna på ordet.</span>
            </div>
            <div v-else-if="form.filterType === 'collection'" class="p2-field"><label class="p2-note" for="fc">Kategori (kollektion)</label><select id="fc" v-model="form.filterValue" class="p2-input" style="min-height: 44px"><option value="">Välj…</option><option v-for="c in shop.collections" :key="c.handle" :value="c.handle">{{ c.title }}</option></select></div>
            <div v-else-if="form.filterType === 'type'" class="p2-field"><label class="p2-note" for="ft">Produkttyp</label><select id="ft" v-model="form.filterValue" class="p2-input" style="min-height: 44px"><option value="">Välj…</option><option v-for="t in shop.productTypes" :key="t" :value="t">{{ t }}</option></select></div>
            <div v-else-if="form.filterType === 'title'" class="p2-field">
              <label class="p2-note" for="fn">Namnet innehåller</label>
              <input id="fn" v-model="form.filterValue" class="p2-input" style="min-height: 44px" maxlength="80" placeholder="t.ex. monster" autocomplete="off">
              <span class="p2-note" style="font-size: 13px">Räknar alla köp där produktens namn innehåller ordet, även butiksprodukter som saknas i Shopify (registrerade som kassaköp).</span>
            </div>
            <div v-else class="p2-field"><label class="p2-note" for="fg">Tagg</label><input id="fg" v-model="form.filterValue" class="p2-input" style="min-height: 44px" list="p2-tags" placeholder="t.ex. magic" autocomplete="off"><datalist id="p2-tags"><option v-for="t in shop.tags" :key="t" :value="t" /></datalist></div>
            <p v-if="form.filterValue" class="p2-note" style="font-size: 13px">Vald: <strong>{{ form.filterType === 'product' ? form.filterLabel || form.filterValue : filterLabelFor() }}</strong></p>
            <p v-if="shop.error" class="p2-note" style="color: var(--p2-danger)">{{ shop.error }}</p>
            <div class="p2-field"><label class="p2-note" for="am2">Räkna</label><select id="am2" v-model="form.ruleMeasure" class="p2-input" style="min-height: 44px"><option value="units">Antal köpta (st)</option><option value="kr">Belopp (kronor)</option></select></div>
          </template>
          <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px">
            <div v-if="rule.threshold" class="p2-field"><label class="p2-note" for="at">{{ form.ruleType === 'level' || form.ruleType === 'skill_level' ? 'Level' : form.ruleType === 'purchased' ? (form.ruleMeasure === 'kr' ? 'Belopp (kr)' : 'Antal (st)') : 'Antal' }}</label><input id="at" v-model="form.ruleThreshold" type="number" min="1" class="p2-input p2-input--mono" style="min-height: 44px"></div>
            <div v-if="rule.skill !== 'none'" class="p2-field"><label class="p2-note" for="as">Spel{{ rule.skill === 'optional' ? ' (valfritt)' : '' }}</label><select id="as" v-model="form.ruleSkillId" class="p2-input" style="min-height: 44px"><option value="">{{ rule.skill === 'optional' ? 'Alla spel' : 'Välj spel…' }}</option><option v-for="s in skills" :key="s.id" :value="s.id">{{ s.name }}</option></select></div>
          </div>
        </fieldset>
        <p v-else-if="form.kind === 'qr'" class="p2-note">Du skapar QR-koderna efter att du sparat. Låt achievementen vara tillfällig (nedan) om den bara ska gå att få under ett event.</p>
        <p v-else class="p2-note">Bara personalen delar ut den, i listan under achievementen.</p>

        <fieldset class="p2-opt">
          <legend>Belöning när den delas ut</legend>
          <div style="display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 10px">
            <div class="p2-field"><label class="p2-note" for="rx">XP</label><input id="rx" v-model="form.rewardXp" type="number" min="0" class="p2-input p2-input--mono" style="min-height: 44px"></div>
            <div class="p2-field"><label class="p2-note" for="rs">Går till</label><select id="rs" v-model="form.rewardSkillId" class="p2-input" style="min-height: 44px"><option value="">Kontots level</option><option v-for="s in skills" :key="s.id" :value="s.id">{{ s.name }} (skill)</option></select></div>
          </div>
        </fieldset>

        <fieldset class="p2-opt">
          <legend>Lås till ett tillfälle (valfritt)</legend>
          <p class="p2-note" style="font-size: 13px">Går bara att få inom tiden, oavsett om den delas ut av en regel, av personal eller av en QR-kod. Innan starten syns den inte för kunderna.</p>
          <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px">
            <div class="p2-field"><label class="p2-note" for="af">Från</label><input id="af" v-model="form.availableFrom" type="datetime-local" class="p2-input" style="min-height: 44px; font-size: 14px"></div>
            <div class="p2-field"><label class="p2-note" for="au">Till</label><input id="au" v-model="form.availableUntil" type="datetime-local" class="p2-input" style="min-height: 44px; font-size: 14px"></div>
          </div>
          <div class="p2-field"><label class="p2-note" for="am">Max antal som kan få den (valfritt)</label><input id="am" v-model="form.maxAwards" type="number" min="1" class="p2-input p2-input--mono" style="min-height: 44px; width: 140px" placeholder="Obegränsat"></div>
        </fieldset>

        <label class="p2-opt-row"><input v-model="form.hidden" type="checkbox"><span>Dold: syns inte för kunden förrän den är upplåst</span></label>
        <label class="p2-opt-row"><input v-model="form.active" type="checkbox"><span>På</span></label>

        <p v-if="form.error" class="p2-banner p2-banner--error" role="alert">{{ form.error }}</p>
        <div style="display: flex; gap: 8px; justify-content: flex-end">
          <button type="button" class="p2-btn p2-btn--sm" @click="form.open = false">Avbryt</button>
          <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="busy || !form.name.trim()" @click="saveForm">{{ busy ? 'Sparar…' : 'Spara' }}</button>
        </div>
      </div>
    </dialog>

    <!-- Ny QR-kod -->
    <dialog v-if="codeForm.open" open class="p2-dlg p2-noprint" aria-label="Ny QR-kod">
      <div class="p2-dlg-box">
        <h2 class="p2-h2">Ny QR-kod</h2>
        <div class="p2-field"><label class="p2-label" for="cl">Namn (för dig)</label><input id="cl" v-model="codeForm.label" class="p2-input" style="min-height: 44px" maxlength="80" placeholder="t.ex. Nexus Night 20 nov, disken"></div>
        <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px">
          <div class="p2-field"><label class="p2-note" for="cf">Gäller från (valfritt)</label><input id="cf" v-model="codeForm.validFrom" type="datetime-local" class="p2-input" style="min-height: 44px; font-size: 14px"></div>
          <div class="p2-field"><label class="p2-note" for="cu">Gäller till (valfritt)</label><input id="cu" v-model="codeForm.validUntil" type="datetime-local" class="p2-input" style="min-height: 44px; font-size: 14px"></div>
        </div>
        <div class="p2-field"><label class="p2-note" for="cm">Max antal som kan skanna den (valfritt)</label><input id="cm" v-model="codeForm.maxUses" type="number" min="1" class="p2-input p2-input--mono" style="min-height: 44px; width: 140px" placeholder="Obegränsat"></div>
        <p v-if="codeForm.error" class="p2-banner p2-banner--error" role="alert">{{ codeForm.error }}</p>
        <div style="display: flex; gap: 8px; justify-content: flex-end">
          <button type="button" class="p2-btn p2-btn--sm" @click="codeForm.open = false">Avbryt</button>
          <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="busy" @click="saveCode">{{ busy ? 'Skapar…' : 'Skapa' }}</button>
        </div>
      </div>
    </dialog>

    <!-- QR att visa eller skriva ut -->
    <dialog v-if="qr.open" open class="p2-dlg" aria-label="QR-kod">
      <div class="p2-dlg-box p2-qrprint" style="align-items: center; text-align: center">
        <span class="p2-eyebrow">Skanna för att hämta</span>
        <h2 class="p2-h2" style="font-size: 26px">{{ qr.title }}</h2>
        <span v-if="qr.label" class="p2-note">{{ qr.label }}</span>
        <div class="p2-qrbox" v-html="qr.svg" />
        <span class="p2-mono" style="font-size: 12px; word-break: break-all">{{ qr.url }}</span>
        <div class="p2-noprint" style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <button type="button" class="p2-btn p2-btn--sm" @click="copy(qr.url)">Kopiera länk</button>
          <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" @click="printQr">Skriv ut</button>
          <button type="button" class="p2-btn p2-btn--sm" @click="qr.open = false">Stäng</button>
        </div>
      </div>
    </dialog>
  </div>
</template>

<style>
@media print {
  .p2-qrprint { position: fixed !important; inset: 0; max-height: none !important; width: 100% !important; box-shadow: none; justify-content: center; }
  .p2-dlg:has(.p2-qrprint) { background: #fff !important; }
}
</style>

<style scoped>
.p2-ach { display: flex; flex-direction: column; gap: 20px; }
.p2-lcard { font: inherit; text-align: left; display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; border: 2px solid var(--p2-line); border-radius: 14px; background: #fff; color: var(--p2-text); cursor: pointer; }
.p2-lcard.is-on { border-color: var(--p2-accent); }
.p2-lcard.is-off { opacity: 0.6; }
.p2-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
.p2-st { padding: 12px 14px; border: 1px solid var(--p2-line); border-radius: 12px; display: flex; flex-direction: column; gap: 2px; }
.p2-stv { font-size: 24px; font-weight: 600; }
.p2-codeRow, .p2-awRow { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 10px 14px; border: 1px solid var(--p2-line); border-radius: 12px; }
.p2-awardRow { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 2fr) auto; gap: 8px; align-items: center; }
@media (max-width: 700px) { .p2-awardRow { grid-template-columns: 1fr; } }
.p2-qrbox { width: min(320px, 70vw); height: min(320px, 70vw); }
.p2-qrbox :deep(svg) { width: 100%; height: 100%; display: block; }
.p2-all { font: inherit; font-size: 13px; font-weight: 600; min-height: 36px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--p2-accent); background: #fff; color: var(--p2-accent); cursor: pointer; }
.p2-all--danger { border-color: var(--p2-input); color: var(--p2-danger); }
.p2-all:disabled { opacity: 0.55; cursor: not-allowed; }
.p2-opt { border: 1px solid var(--p2-line); border-radius: 12px; padding: 12px 14px 14px; margin: 0; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.p2-opt legend { padding: 0 6px; font-size: 14px; font-weight: 600; }
.p2-pickList { display: flex; flex-direction: column; border: 1px solid var(--p2-line); border-radius: 10px; overflow: hidden; max-height: 220px; overflow-y: auto; }
.p2-pick { font: inherit; text-align: left; padding: 10px 12px; background: #fff; border: 0; border-bottom: 1px solid var(--p2-line-soft); cursor: pointer; }
.p2-pick:hover { background: var(--p2-side); }
.p2-opt-row { display: flex; gap: 10px; align-items: center; font-size: 14px; min-height: 36px; }
.p2-opt-row input { width: 18px; height: 18px; accent-color: var(--p2-accent); margin: 0; flex: none; }
.p2-dlg { position: fixed; inset: 0; z-index: 50; width: 100%; height: 100%; margin: 0; padding: 16px; border: 0; background: rgba(26, 26, 26, 0.45); display: flex; align-items: center; justify-content: center; }
.p2-dlg-box { background: #fff; border-radius: 16px; padding: 24px; width: min(600px, 100%); max-height: 92vh; overflow: auto; display: flex; flex-direction: column; gap: 14px; color: var(--p2-text); }
</style>
