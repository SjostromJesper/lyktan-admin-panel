<script setup lang="ts">
// Registrera ett butiksköp för en medlem. Köp i kassan syns inte i Shopify, så personalen skriver in dem här:
// de ger XP till kontots level (1 kr = 1 XP) och räknas av achievements på en produkt eller kategori.
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Registrera kassaköp' })

type Member = { id: string, first_name: string, last_name: string, phone: string | null, email: string | null, qr_token: string | null }
type Item = { id: string, name: string, priceKr: number | null, tags: string[], active: boolean }
type Recent = { id: string, memberName: string, createdBy: string | null, at: string, totalKr: number, lines: { title: string, quantity: number, amountKr: number }[] }
type Row = { key: number, productId: string | null, title: string, quantity: number | string, unitKr: number | null, amountKr: number | string, manual: boolean, tags: string[] }

const { canEditMembers } = usePermissions()
const { data, error, refresh } = await useFetch<{ migrated: boolean, items: Item[], recent: Recent[] }>('/api/portal2/konton/kassakop')
const items = computed(() => (data.value?.items ?? []).filter((i) => i.active))
const recent = computed(() => data.value?.recent ?? [])

const busy = ref(false)
const errorText = ref('')
const notice = ref('')

// --- Vem? --------------------------------------------------------------------------------------
const members = ref<Member[]>([])
const route = useRoute()
onMounted(async () => {
  try { members.value = (await $fetch<{ members: Member[] }>('/api/members')).members } catch { errorText.value = 'Kunde inte hämta medlemmar.' }
  // Från en medlems sida (Lägg till köp i butik) är personen redan vald.
  const wanted = typeof route.query.medlem === 'string' ? route.query.medlem : ''
  const hit = wanted ? members.value.find((m) => m.id === wanted) : null
  if (hit) choose(hit)
})
const query = ref('')
const member = ref<Member | null>(null)
const nameOf = (m: Member) => `${m.first_name} ${m.last_name}`.trim() || m.email || '(namnlös)'
const digits = (s: string | null) => String(s ?? '').replace(/\D/g, '')
const matches = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (q.length < 2) return []
  const qd = digits(q)
  return members.value.filter((m) => nameOf(m).toLowerCase().includes(q) || (m.email ?? '').toLowerCase().includes(q) || (qd.length >= 3 && digits(m.phone).includes(qd))).slice(0, 8)
})
// En streckkodsläsare eller kameraskanning skriver in medlemskortets kod: då väljs medlemmen direkt.
watch(query, (q) => {
  const hit = members.value.find((m) => m.qr_token && m.qr_token === q.trim())
  if (hit) choose(hit)
})
const choose = (m: Member) => { member.value = m; query.value = ''; notice.value = '' }

// --- Vad köptes? -------------------------------------------------------------------------------
let seq = 1
const rows = ref<Row[]>([])
const blankRow = (): Row => ({ key: seq++, productId: null, title: '', quantity: 1, unitKr: null, amountKr: '', manual: false, tags: [] })
const addItem = (item: Item) => {
  const same = rows.value.find((r) => r.title === item.name && !r.manual)
  if (same) { same.quantity = Number(same.quantity) + 1; recalc(same); return }
  const r = blankRow()
  Object.assign(r, { title: item.name, unitKr: item.priceKr, tags: item.tags, amountKr: item.priceKr ?? '' })
  rows.value.push(r)
}
// Sök bland alla produkter i Shopify (även sådana som bara säljs i butik). Produkten kopplas till köpet med sitt id,
// så achievements på just den produkten, dess kategori eller taggar räknar köpet.
type ShopProduct = { id: string, title: string, status: string, storeOnly?: boolean, priceKr: number }
const pick = reactive({ q: '', results: [] as ShopProduct[], total: 0, error: '', quiet: false })
let pickTimer: ReturnType<typeof setTimeout> | undefined
const searchProducts = async (q: string) => {
  try {
    const res = await $fetch<{ products: ShopProduct[], total: number }>('/api/portal2/konton/shop-products', { query: { q: q.trim() } })
    pick.results = res.products; pick.total = res.total; pick.error = ''
  } catch { pick.error = 'Kunde inte hämta produkter från Shopify.' }
}
watch(() => pick.q, (q) => {
  clearTimeout(pickTimer)
  // När fältet töms efter ett val ska listan förbli stängd.
  if (pick.quiet) { pick.quiet = false; return }
  pickTimer = setTimeout(() => searchProducts(q), 250)
})
const addProduct = (p: ShopProduct) => {
  const same = rows.value.find((r) => r.productId === p.id)
  if (same) same.quantity = Number(same.quantity) + 1
  else {
    const r = blankRow()
    Object.assign(r, { productId: p.id, title: p.title, unitKr: p.priceKr, amountKr: p.priceKr })
    rows.value.push(r)
  }
  if (same) recalc(same)
  clearTimeout(pickTimer)
  pick.results = []
  if (pick.q !== '') { pick.quiet = true; pick.q = '' }
}
const addBlank = () => rows.value.push(blankRow())
const recalc = (r: Row) => { if (r.unitKr !== null && !r.manual) r.amountKr = Math.round(r.unitKr * Number(r.quantity || 0) * 100) / 100 }
const num = (v: number | string) => Number(String(v).replace(',', '.'))
const valid = computed(() => !!member.value && rows.value.length > 0 && rows.value.every((r) => r.title.trim() && Number.isInteger(Number(r.quantity)) && Number(r.quantity) >= 1 && Number.isFinite(num(r.amountKr)) && String(r.amountKr) !== '' && num(r.amountKr) >= 0))
const totalKr = computed(() => rows.value.reduce((s, r) => s + (Number.isFinite(num(r.amountKr)) ? num(r.amountKr) : 0), 0))
const totalXp = computed(() => rows.value.reduce((s, r) => s + (Number.isFinite(num(r.amountKr)) ? Math.floor(num(r.amountKr)) : 0), 0))
const kr = (n: number) => `${n.toLocaleString('sv-SE', { maximumFractionDigits: 2 })} kr`

const run = async (fn: () => Promise<void>, fallback: string) => {
  busy.value = true; errorText.value = ''
  try { await fn() } catch (err: any) { errorText.value = err?.data?.statusMessage || fallback } finally { busy.value = false }
}

const submit = () => run(async () => {
  const m = member.value!
  const res = await $fetch<{ xp: number, awarded: string[], awardNote: string | null }>('/api/portal2/konton/kassakop', { method: 'POST', body: { memberId: m.id, lines: rows.value.map((r) => ({ productId: r.productId, title: r.title, quantity: Number(r.quantity), amountKr: r.amountKr, tags: r.tags })) } })
  notice.value = `Registrerat för ${nameOf(m)}: ${kr(totalKr.value)}, +${res.xp} XP till level.`
    + (res.awarded.length ? ` Fick achievement: ${res.awarded.join(', ')}.` : res.awardNote ? ` ${res.awardNote}` : '')
  rows.value = []
  member.value = null
  await refresh()
}, 'Kunde inte registrera köpet.')

const undo = (r: Recent) => run(async () => {
  if (!window.confirm(`Ångra köpet för ${r.memberName} (${kr(r.totalKr)})? XP:n tas bort.`)) return
  await $fetch(`/api/portal2/konton/kassakop/${r.id}`, { method: 'DELETE' })
  notice.value = 'Köpet är borttaget.'
  await refresh()
}, 'Kunde inte ångra.')

// --- Snabbval (butiksprodukter) -----------------------------------------------------------------
const form = reactive({ open: false, id: '', name: '', priceKr: '' as number | string, tags: '', error: '' })
const openForm = (i?: Item) => Object.assign(form, { open: true, id: i?.id ?? '', name: i?.name ?? '', priceKr: i?.priceKr ?? '', tags: i?.tags.join(', ') ?? '', error: '' })
const saveItem = () => run(async () => {
  form.error = ''
  try {
    const body = { name: form.name, priceKr: form.priceKr, tags: form.tags }
    if (form.id) await $fetch(`/api/portal2/konton/butiksprodukter/${form.id}`, { method: 'PATCH', body })
    else await $fetch('/api/portal2/konton/butiksprodukter', { method: 'POST', body })
    form.open = false
    await refresh()
  } catch (err: any) { form.error = err?.data?.statusMessage || 'Kunde inte spara.' }
}, 'Kunde inte spara.')
const removeItem = (i: Item) => run(async () => {
  if (!window.confirm(`Ta bort snabbvalet "${i.name}"? Redan registrerade köp påverkas inte.`)) return
  await $fetch(`/api/portal2/konton/butiksprodukter/${i.id}`, { method: 'DELETE' })
  await refresh()
}, 'Kunde inte ta bort.')

const when = (iso: string) => new Date(iso).toLocaleString('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' })
</script>

<template>
  <div class="p2-kassa">
    <header class="p2-head">
      <div class="p2-head-text">
        <span class="p2-eyebrow">Konton</span>
        <h1 class="p2-h1">Registrera kassaköp</h1>
      </div>
    </header>

    <p v-if="error" class="p2-banner p2-banner--error" role="alert">Kunde inte hämta sidan.</p>
    <p v-if="data && !data.migrated" class="p2-banner">Kassaköp sparas först när migration 0057 är körd i Supabase.</p>
    <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}</p>
    <p v-if="notice" class="p2-banner" role="status">{{ notice }}</p>

    <div v-if="data?.migrated" class="p2-split">
      <div style="flex: 3 1 460px; min-width: 0; display: flex; flex-direction: column; gap: 20px">
        <!-- 1. Vem? -->
        <section class="p2-card p2-card--pad" style="gap: 12px" aria-label="Medlem">
          <h2 class="p2-h2">1. Vem handlade?</h2>
          <div v-if="member" class="p2-chosen">
            <div style="display: flex; flex-direction: column; min-width: 0"><strong>{{ nameOf(member) }}</strong><span class="p2-note">{{ [member.email, member.phone].filter(Boolean).join(' · ') }}</span></div>
            <button type="button" class="p2-btn p2-btn--sm" @click="member = null">Byt</button>
          </div>
          <template v-else>
            <input v-model="query" class="p2-input" style="min-height: 48px" placeholder="Skanna medlemskortet, eller sök namn, telefon eller e-post" autocomplete="off" autofocus aria-label="Sök medlem">
            <div v-if="matches.length" class="p2-pickList" role="listbox">
              <button v-for="m in matches" :key="m.id" type="button" role="option" class="p2-pick" @click="choose(m)">
                <strong>{{ nameOf(m) }}</strong> <span class="p2-note">{{ [m.email, m.phone].filter(Boolean).join(' · ') }}</span>
              </button>
            </div>
            <p v-else-if="query.trim().length >= 2" class="p2-note">Ingen träff. Kontrollera stavningen, eller att personen har ett konto.</p>
          </template>
        </section>

        <!-- 2. Vad? -->
        <section class="p2-card p2-card--pad" style="gap: 14px" aria-label="Köp">
          <h2 class="p2-h2">2. Vad köptes?</h2>
          <div class="p2-field">
            <label class="p2-note" for="kp">Sök bland alla produkter</label>
            <input id="kp" v-model="pick.q" class="p2-input" style="min-height: 48px" placeholder="Klicka för att se alla, eller skriv t.ex. Monster" autocomplete="off" :disabled="!canEditMembers" @focus="searchProducts(pick.q)">
            <div v-if="pick.results.length" class="p2-pickList" role="listbox" style="max-height: 260px; overflow-y: auto">
              <button v-for="p in pick.results" :key="p.id" type="button" role="option" class="p2-pick" @click="addProduct(p)">
                <strong>{{ p.title }}</strong><span class="p2-note">{{ kr(p.priceKr) }}{{ p.storeOnly ? ' · bara i butik' : '' }}{{ p.status === 'ACTIVE' ? '' : ' · utkast' }}</span>
              </button>
              <span v-if="pick.total > pick.results.length" class="p2-note" style="padding: 8px 14px">Visar {{ pick.results.length }} av {{ pick.total }} – skriv för att snäva in.</span>
            </div>
            <span v-else-if="pick.q.trim()" class="p2-note">Ingen produkt i Shopify heter så. Använd ett snabbval eller en egen rad nedan.</span>
            <span v-if="pick.error" class="p2-note" style="color: var(--p2-danger)">{{ pick.error }}</span>
          </div>
          <div v-if="items.length" style="display: flex; flex-wrap: wrap; gap: 8px">
            <button v-for="i in items" :key="i.id" type="button" class="p2-chipbtn" :disabled="!canEditMembers" @click="addItem(i)">+ {{ i.name }}<span v-if="i.priceKr !== null" class="p2-note" style="margin-left: 6px">{{ kr(i.priceKr) }}</span></button>
          </div>

          <div v-if="rows.length" class="p2-lines">
            <div class="p2-line p2-linehead"><span>Produkt</span><span>Antal</span><span>Summa (kr)</span><span /></div>
            <div v-for="(r, i) in rows" :key="r.key" class="p2-line">
              <input v-model="r.title" class="p2-input" style="min-height: 44px" placeholder="t.ex. Monster Ultra" :disabled="!!r.productId" :title="r.productId ? 'Produkt från Shopify' : undefined" :aria-label="`Produkt rad ${i + 1}`" maxlength="120">
              <input v-model="r.quantity" type="number" min="1" class="p2-input p2-input--mono" style="min-height: 44px" :aria-label="`Antal rad ${i + 1}`" @input="recalc(r)">
              <input v-model="r.amountKr" inputmode="decimal" class="p2-input p2-input--mono" style="min-height: 44px" :aria-label="`Summa rad ${i + 1}`" placeholder="0" @input="r.manual = true">
              <button type="button" class="p2-all p2-all--danger" :aria-label="`Ta bort rad ${i + 1}`" @click="rows.splice(i, 1)">×</button>
            </div>
          </div>
          <p v-else class="p2-note">Sök en produkt ovan, välj ett snabbval eller lägg till en egen rad.</p>
          <button type="button" class="p2-btn p2-btn--sm" style="align-self: flex-start" :disabled="!canEditMembers || rows.length >= 30" @click="addBlank">+ Lägg till rad</button>

          <div class="p2-total">
            <span>Totalt <strong>{{ kr(totalKr) }}</strong> · <strong>+{{ totalXp }} XP</strong> till level</span>
            <button type="button" class="p2-btn p2-btn--primary" :disabled="busy || !valid || !canEditMembers" @click="submit">{{ busy ? 'Registrerar…' : 'Registrera köp' }}</button>
          </div>
          <p class="p2-note" style="font-size: 13px">Achievements som köpet ger delas ut när kunden öppnar sitt konto.</p>
        </section>

        <!-- Senaste -->
        <section class="p2-card p2-card--pad" style="gap: 10px" aria-label="Senaste registreringar">
          <h2 class="p2-h2">Senaste registreringar</h2>
          <div v-for="r in recent" :key="r.id" class="p2-recent">
            <div style="display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto">
              <span><strong>{{ r.memberName }}</strong> · {{ kr(r.totalKr) }}</span>
              <span class="p2-note">{{ r.lines.map((l) => `${l.title}${l.quantity > 1 ? ` ×${l.quantity}` : ''}`).join(', ') }}</span>
              <span class="p2-note" style="font-size: 12px">{{ when(r.at) }}{{ r.createdBy ? ` · ${r.createdBy}` : '' }}</span>
            </div>
            <button type="button" class="p2-all p2-all--danger" :disabled="busy || !canEditMembers" @click="undo(r)">Ångra</button>
          </div>
          <p v-if="!recent.length" class="p2-note">Inga registrerade kassaköp än.</p>
        </section>
      </div>

      <!-- Snabbval -->
      <aside class="p2-card p2-card--pad" style="flex: 1 1 280px; max-width: 380px; gap: 12px; align-self: flex-start" aria-label="Snabbval">
        <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 8px">
          <h2 class="p2-h2">Snabbval</h2>
          <button type="button" class="p2-btn p2-btn--sm" :disabled="!canEditMembers" @click="openForm()">+ Ny</button>
        </div>
        <p class="p2-note" style="font-size: 13px">Butiksprodukter du säljer ofta. Taggarna kan användas som kategori i achievements.</p>
        <div v-for="i in items" :key="i.id" class="p2-recent">
          <div style="display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto"><strong>{{ i.name }}</strong><span class="p2-note">{{ i.priceKr !== null ? kr(i.priceKr) : 'Inget pris' }}{{ i.tags.length ? ` · ${i.tags.join(', ')}` : '' }}</span></div>
          <button type="button" class="p2-all" :disabled="busy || !canEditMembers" @click="openForm(i)">Ändra</button>
          <button type="button" class="p2-all p2-all--danger" :disabled="busy || !canEditMembers" @click="removeItem(i)">×</button>
        </div>
        <p v-if="!items.length" class="p2-note">Inga snabbval än.</p>
      </aside>
    </div>

    <dialog v-if="form.open" open class="p2-dlg" aria-label="Snabbval">
      <div class="p2-dlg-box">
        <h2 class="p2-h2">{{ form.id ? 'Ändra snabbval' : 'Nytt snabbval' }}</h2>
        <div class="p2-field"><label class="p2-label" for="sn">Namn</label><input id="sn" v-model="form.name" class="p2-input" style="min-height: 44px" maxlength="80" placeholder="t.ex. Monster Energy"></div>
        <div class="p2-field"><label class="p2-label" for="sp">Pris per styck (kr, valfritt)</label><input id="sp" v-model="form.priceKr" inputmode="decimal" class="p2-input p2-input--mono" style="min-height: 44px; width: 140px"></div>
        <div class="p2-field"><label class="p2-label" for="st">Taggar (valfritt, med komma)</label><input id="st" v-model="form.tags" class="p2-input" style="min-height: 44px" placeholder="t.ex. energidryck, dryck"></div>
        <p v-if="form.error" class="p2-banner p2-banner--error" role="alert">{{ form.error }}</p>
        <div style="display: flex; gap: 8px; justify-content: flex-end">
          <button type="button" class="p2-btn p2-btn--sm" @click="form.open = false">Avbryt</button>
          <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="busy || !form.name.trim()" @click="saveItem">{{ busy ? 'Sparar…' : 'Spara' }}</button>
        </div>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.p2-kassa { display: flex; flex-direction: column; gap: 20px; }
.p2-chosen { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 12px; background: var(--p2-ok-bg); border: 1px solid var(--p2-ok-line); }
.p2-pickList { display: flex; flex-direction: column; border: 1px solid var(--p2-line); border-radius: 10px; overflow: hidden; }
.p2-pick { font: inherit; text-align: left; padding: 12px 14px; background: #fff; border: 0; border-bottom: 1px solid var(--p2-line-soft); cursor: pointer; display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: baseline; }
.p2-pick:hover { background: var(--p2-side); }
.p2-chipbtn { font: inherit; font-size: 14px; font-weight: 600; min-height: 44px; padding: 0 16px; border-radius: 22px; border: 1px solid var(--p2-input); background: #fff; color: var(--p2-text); cursor: pointer; }
.p2-chipbtn:hover { border-color: var(--p2-accent); }
.p2-chipbtn:disabled { opacity: 0.55; cursor: not-allowed; }
.p2-lines { display: flex; flex-direction: column; gap: 8px; }
.p2-line { display: grid; grid-template-columns: minmax(0, 3fr) 90px 120px 44px; gap: 8px; align-items: center; }
.p2-linehead { font-size: 12px; color: var(--p2-mute); text-transform: uppercase; letter-spacing: 0.06em; }
.p2-total { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; padding-top: 12px; border-top: 1px solid var(--p2-line); }
.p2-recent { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border: 1px solid var(--p2-line); border-radius: 12px; }
.p2-all { font: inherit; font-size: 13px; font-weight: 600; min-height: 36px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--p2-accent); background: #fff; color: var(--p2-accent); cursor: pointer; }
.p2-all--danger { border-color: var(--p2-input); color: var(--p2-danger); }
.p2-all:disabled { opacity: 0.55; cursor: not-allowed; }
.p2-dlg { position: fixed; inset: 0; z-index: 50; width: 100%; height: 100%; margin: 0; padding: 16px; border: 0; background: rgba(26, 26, 26, 0.45); display: flex; align-items: center; justify-content: center; }
.p2-dlg-box { background: #fff; border-radius: 16px; padding: 24px; width: min(480px, 100%); max-height: 92vh; overflow: auto; display: flex; flex-direction: column; gap: 14px; color: var(--p2-text); }
@media (max-width: 600px) { .p2-line { grid-template-columns: minmax(0, 1fr) 70px 90px 40px; } }
</style>
