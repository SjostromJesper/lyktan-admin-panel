<script setup lang="ts">
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Produkter' })

type Row = { id: string, title: string, vendor: string, sku: string, tags: string[], status: string, stock: number, price: number, imageUrl: string | null, web: boolean, storeOnly: boolean }
type Result = {
  total: number
  categories: { key: string, label: string, count: number }[]
  allCount: number
  counts: Record<string, number>
  matching: number
  page: number
  pageSize: number
  products: Row[]
  facets: { tags: { name: string, count: number }[], vendors: { name: string, count: number }[] }
}

const route = useRoute()
const router = useRouter()
const { canEditProducts, canViewProducts } = usePermissions()

// All filters live in the URL query so a filtered view can be bookmarked.
const str = (key: string) => (typeof route.query[key] === 'string' ? (route.query[key] as string) : '')
const list = (key: string) => str(key).split(',').filter(Boolean)

const status = computed(() => str('status') || 'alla')
const kategori = computed(() => str('kategori') || 'alla')
const sort = computed(() => str('sort') || 'updated')
const page = computed(() => Math.max(1, Number(str('page')) || 1))
const tags = computed(() => list('tag'))
const vendors = computed(() => list('vendor'))

const setQuery = (patch: Record<string, string | null>, resetPage = true) => {
  const next: Record<string, string> = {}
  for (const [k, v] of Object.entries(route.query)) if (typeof v === 'string' && v) next[k] = v
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === '') delete next[k]
    else next[k] = v
  }
  if (resetPage && !('page' in patch)) delete next.page
  router.replace({ query: next })
}

const { data, error, status: fetchStatus } = await useFetch<Result>('/api/portal2/products', {
  query: computed(() => ({ ...route.query })),
  watch: [() => route.query],
  immediate: canViewProducts.value
})

// Hela katalogen, oavsett vilka filter som är valda på sidan.
const exporting = ref(false)
const exportError = ref('')

const downloadCsv = async () => {
  exporting.value = true
  exportError.value = ''

  try {
    const { csv } = await $fetch<{ csv: string }>('/api/portal2/products/export')
    // BOM-tecknet först så att Excel läser å, ä och ö rätt.
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `produkter-${new Date().toLocaleDateString('sv-SE')}.csv`
    link.click()
    URL.revokeObjectURL(url)
  } catch (err: any) {
    exportError.value = err?.data?.statusMessage || 'Kunde inte skapa filen. Försök igen.'
  } finally {
    exporting.value = false
  }
}

// Search and price inputs update the URL after a short pause.
const q = ref(str('q'))
const pmin = ref(str('min'))
const pmax = ref(str('max'))
let timer: ReturnType<typeof setTimeout> | undefined
const later = (fn: () => void) => {
  clearTimeout(timer)
  timer = setTimeout(fn, 350)
}
watch(q, (v) => later(() => setQuery({ q: v.trim() || null })))
watch(pmin, (v) => later(() => setQuery({ min: v || null })))
watch(pmax, (v) => later(() => setQuery({ max: v || null })))

const toggleIn = (key: 'tag' | 'vendor', value: string) => {
  const current = list(key)
  const next = current.includes(value) ? current.filter((x) => x !== value) : [...current, value]
  setQuery({ [key]: next.join(',') || null })
}

const clear = () => {
  q.value = ''
  pmin.value = ''
  pmax.value = ''
  router.replace({ query: {} })
}

const CHIPS = [
  ['alla', 'Alla'], ['aktiva', 'Aktiva'], ['utkast', 'Utkast'], ['slut', 'Slut i lager'], ['lag', 'Lågt lager'], ['ejweb', 'Syns inte i webshop'], ['butik', 'Bara i butik']
] as const
const SORTS = [
  ['updated', 'Senast ändrad'], ['created', 'Senast skapad'], ['name', 'Namn A–Ö'], ['priceAsc', 'Pris: lägst först'],
  ['priceDesc', 'Pris: högst först'], ['stockAsc', 'Lager: minst först'], ['stockDesc', 'Lager: mest först']
] as const

// Selected tags/vendors stay visible even if they fall outside the top of the facet list.
const tagFacets = computed(() => {
  const top = (data.value?.facets.tags ?? []).slice(0, 14)
  const missing = tags.value.filter((t) => !top.some((x) => x.name === t)).map((name) => ({ name, count: 0 }))
  return [...top, ...missing]
})
const vendorFacets = computed(() => {
  const top = (data.value?.facets.vendors ?? []).slice(0, 6)
  const missing = vendors.value.filter((t) => !top.some((x) => x.name === t)).map((name) => ({ name, count: 0 }))
  return [...top, ...missing]
})

const rows = computed(() => data.value?.products ?? [])
const selected = ref<Record<string, boolean>>({})
const selCount = computed(() => Object.values(selected.value).filter(Boolean).length)
const allSel = computed(() => rows.value.length > 0 && rows.value.every((r) => selected.value[r.id]))
const toggleAll = () => {
  const on = !allSel.value
  const next = { ...selected.value }
  for (const r of rows.value) next[r.id] = on
  selected.value = next
}

const pages = computed(() => Math.max(1, Math.ceil((data.value?.matching ?? 0) / (data.value?.pageSize ?? 50))))
const from = computed(() => ((data.value?.page ?? 1) - 1) * (data.value?.pageSize ?? 50) + 1)
const to = computed(() => Math.min(data.value?.matching ?? 0, from.value + rows.value.length - 1))
const kr = (n: number) => `${n.toLocaleString('sv-SE')} kr`

// --- Mass actions: choose → preview (nothing written) → confirm → result.
type Plan = { id: string, title: string, before: string, after: string, skip?: string }
type Outcome = { id: string, title: string, ok: boolean, message?: string }
const bulk = reactive({ action: '' as '' | 'tag' | 'status' | 'pricePct' | 'publish' | 'storeOnly', value: '', plans: [] as Plan[], results: [] as Outcome[], busy: false, error: '' })
const BULK_ACTIONS = [['tag', 'Lägg till tagg'], ['status', 'Ändra status'], ['pricePct', 'Justera pris %'], ['publish', 'Publicera i webshop'], ['storeOnly', 'Bara i butik']] as const
const bulkTitle = computed(() => BULK_ACTIONS.find(([k]) => k === bulk.action)?.[1] ?? '')
const bulkOpen = computed(() => bulk.action !== '')

const startBulk = (action: typeof bulk.action) => {
  bulk.action = action
  bulk.value = action === 'status' ? 'ACTIVE' : action === 'storeOnly' ? 'on' : ''
  bulk.plans = []
  bulk.results = []
  bulk.error = ''
}
const closeBulk = () => {
  bulk.action = ''
  bulk.plans = []
  bulk.results = []
}
const bulkCall = async (confirm: boolean) => {
  bulk.busy = true
  bulk.error = ''
  try {
    const ids = Object.keys(selected.value).filter((k) => selected.value[k])
    const res = await $fetch<{ applied: boolean, plans?: Plan[], results?: Outcome[] }>('/api/portal2/products/bulk', { method: 'POST', body: { ids, action: bulk.action, value: bulk.value, confirm } })
    if (res.applied) {
      bulk.results = res.results ?? []
      selected.value = {}
      await refreshNuxtData()
    } else {
      bulk.plans = res.plans ?? []
    }
  } catch (err: any) {
    bulk.error = err?.data?.statusMessage || 'Något gick fel – inget har ändrats.'
  } finally {
    bulk.busy = false
  }
}
const willChange = computed(() => bulk.plans.filter((p) => !p.skip).length)

// --- "Bara i butik" direkt på raden: ett klick sparar i Shopify, raden uppdateras på en gång och återgår om det misslyckas.
const storeBusy = ref<Record<string, boolean>>({})
const rowError = ref('')
const toggleStoreOnly = async (r: Row) => {
  if (storeBusy.value[r.id] || !canEditProducts.value) return
  const next = !r.storeOnly
  storeBusy.value = { ...storeBusy.value, [r.id]: true }
  rowError.value = ''
  r.storeOnly = next
  try {
    await $fetch(`/api/portal2/products/${r.id}`, { method: 'PATCH', body: { storeOnly: next } })
    await refreshNuxtData() // uppdaterar flikar och räknare, t.ex. "Bara i butik"
  } catch (err: any) {
    r.storeOnly = !next
    rowError.value = `${r.title}: ${err?.data?.statusMessage || 'Kunde inte spara – inget har ändrats.'}`
  } finally {
    storeBusy.value = { ...storeBusy.value, [r.id]: false }
  }
}
</script>

<template>
  <div class="p2-prods">
    <header class="p2-head">
      <div class="p2-head-text">
        <span class="p2-eyebrow">{{ data ? `${data.total} produkter i katalogen` : '' }}</span>
        <h1 class="p2-h1">Produkter</h1>
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 8px">
        <button type="button" class="p2-btn p2-btn--pill" :disabled="exporting || !canViewProducts" @click="downloadCsv">{{ exporting ? 'Skapar fil…' : 'Ladda ner CSV' }}</button>
        <NuxtLink to="/portal-2/produkter/ny" class="p2-btn p2-btn--primary p2-btn--pill">+ Ny produkt</NuxtLink>
      </div>
    </header>

    <p v-if="exportError" class="p2-banner p2-banner--error" role="alert">{{ exportError }}</p>

    <p v-if="error" class="p2-banner p2-banner--error" role="alert">Kunde inte hämta produkter från Shopify. Försök ladda om sidan.</p>
    <p v-if="rowError" class="p2-banner p2-banner--error" role="alert">{{ rowError }}</p>

    <nav class="p2-tabs" aria-label="Kategori">
      <button type="button" class="p2-tab" :aria-current="kategori === 'alla' ? 'page' : undefined" @click="setQuery({ kategori: null })">
        Alla<span class="p2-mono p2-tabcount">{{ data?.allCount ?? '–' }}</span>
      </button>
      <button v-for="c in data?.categories ?? []" :key="c.key" type="button" class="p2-tab" :aria-current="kategori === c.key ? 'page' : undefined" @click="setQuery({ kategori: c.key })">
        {{ c.label }}<span class="p2-mono p2-tabcount">{{ c.count }}</span>
      </button>
    </nav>

    <div role="group" aria-label="Snabbfilter" style="display: flex; flex-wrap: wrap; gap: 8px">
      <button v-for="[key, label] in CHIPS" :key="key" type="button" class="p2-pchip" :aria-pressed="status === key" @click="setQuery({ status: key === 'alla' ? null : key })">
        {{ label }}<span class="p2-mono" style="font-size: 12px; opacity: 0.75">{{ data?.counts[key] ?? '–' }}</span>
      </button>
    </div>

    <div class="p2-split">
      <aside class="p2-card p2-filters" aria-label="Filter">
        <div class="p2-field">
          <label for="sok" class="p2-label">Sök</label>
          <input id="sok" v-model="q" type="search" placeholder="Namn, SKU eller EAN" class="p2-input" style="min-height: 44px; font-size: 15px">
        </div>

        <fieldset class="p2-fs">
          <legend class="p2-label">Taggar</legend>
          <label v-for="t in tagFacets" :key="t.name" class="p2-check-row">
            <input type="checkbox" :checked="tags.includes(t.name)" @change="toggleIn('tag', t.name)">
            <span style="flex: 1 1 auto">{{ t.name }}</span>
            <span class="p2-mono p2-mute" style="font-size: 12px">{{ t.count }}</span>
          </label>
        </fieldset>

        <fieldset class="p2-fs">
          <legend class="p2-label">Leverantör</legend>
          <label v-for="v in vendorFacets" :key="v.name" class="p2-check-row">
            <input type="checkbox" :checked="vendors.includes(v.name)" @change="toggleIn('vendor', v.name)">
            <span style="flex: 1 1 auto">{{ v.name }}</span>
            <span class="p2-mono p2-mute" style="font-size: 12px">{{ v.count }}</span>
          </label>
        </fieldset>

        <fieldset class="p2-fs">
          <legend class="p2-label">Pris (kr)</legend>
          <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px">
            <div class="p2-field"><label for="pmin" class="p2-note">Från</label><input id="pmin" v-model="pmin" type="number" min="0" placeholder="0" class="p2-input p2-input--mono" style="min-height: 40px; font-size: 14px"></div>
            <div class="p2-field"><label for="pmax" class="p2-note">Till</label><input id="pmax" v-model="pmax" type="number" min="0" placeholder="max" class="p2-input p2-input--mono" style="min-height: 40px; font-size: 14px"></div>
          </div>
        </fieldset>

        <button type="button" class="p2-btn p2-btn--sm" @click="clear">Rensa alla filter</button>
      </aside>

      <section aria-label="Produktlista" style="flex: 999 1 560px; min-width: 0; display: flex; flex-direction: column; gap: 12px">
        <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px">
          <span style="font-size: 14px; color: var(--p2-chip-text)">{{ data ? `Visar ${data.matching ? `${from}–${to}` : 0} av ${data.matching}` : 'Hämtar…' }}</span>
          <div style="display: flex; align-items: center; gap: 8px">
            <label for="sort" style="font-size: 14px; color: var(--p2-chip-text)">Sortera</label>
            <select id="sort" class="p2-input" style="width: auto; min-height: 44px; font-size: 14px" :value="sort" @change="setQuery({ sort: ($event.target as HTMLSelectElement).value === 'updated' ? null : ($event.target as HTMLSelectElement).value })">
              <option v-for="[v, l] in SORTS" :key="v" :value="v">{{ l }}</option>
            </select>
          </div>
        </div>

        <div v-if="selCount" class="p2-bulk" role="toolbar" aria-label="Massåtgärder">
          <span style="font-size: 14px; font-weight: 600; margin-right: 6px">{{ selCount }} {{ selCount === 1 ? 'vald' : 'valda' }}</span>
          <button v-for="[key, label] in BULK_ACTIONS" :key="key" type="button" :disabled="!canEditProducts" :title="canEditProducts ? undefined : 'Saknar behörighet'" @click="startBulk(key)">{{ label }}</button>
          <button type="button" style="margin-left: auto; text-decoration: underline; border: 0" @click="selected = {}">Avmarkera</button>
        </div>

        <div class="p2-card p2-table-scroll" :style="{ opacity: fetchStatus === 'pending' ? 0.6 : 1 }">
          <div style="min-width: 960px">
            <div class="p2-prow p2-phead">
              <input type="checkbox" aria-label="Markera alla" :checked="allSel" @change="toggleAll">
              <span>Bild</span><span>Produkt</span><span>Status</span><span>Taggar</span><span style="text-align: right">Lager</span><span style="text-align: right">Pris</span><span title="Syns i webshopen med pris men går inte att köpa online">Bara i butik</span><span>Webshop</span>
            </div>
            <div v-for="r in rows" :key="r.id" class="p2-prow" :style="{ background: selected[r.id] ? '#fdf6f2' : '#ffffff' }">
              <input v-model="selected[r.id]" type="checkbox" aria-label="Markera produkt">
              <img v-if="r.imageUrl" :src="r.imageUrl" alt="" class="p2-pimg" loading="lazy">
              <span v-else class="p2-pimg" aria-hidden="true" />
              <div style="display: flex; flex-direction: column; gap: 2px; min-width: 0">
                <NuxtLink :to="`/portal-2/produkter/${r.id}`" style="font-size: 15px; font-weight: 600; color: var(--p2-text); text-decoration: none">{{ r.title }}</NuxtLink>
                <span class="p2-note">{{ r.vendor || '–' }} · <span class="p2-mono">{{ r.sku || '–' }}</span><span v-if="r.storeOnly" class="p2-chip" style="margin-left: 8px">Bara i butik</span></span>
              </div>
              <span class="p2-chip" :class="r.status === 'ACTIVE' ? 'p2-chip--ok' : ''" style="justify-self: start">{{ r.status === 'ACTIVE' ? 'Aktiv' : r.status === 'DRAFT' ? 'Utkast' : 'Arkiverad' }}</span>
              <div style="display: flex; flex-wrap: wrap; gap: 4px">
                <span v-for="t in r.tags.slice(0, 3)" :key="t" class="p2-tag">{{ t }}</span>
              </div>
              <span class="p2-mono" style="text-align: right; font-size: 15px; font-weight: 500" :style="{ color: r.stock <= 0 ? 'var(--p2-danger)' : r.stock <= 2 ? 'var(--p2-warn)' : undefined }">{{ r.stock <= 0 ? 'Slut' : r.stock }}</span>
              <span class="p2-mono" style="text-align: right; font-size: 15px">{{ kr(r.price) }}</span>
              <button
                type="button"
                role="switch"
                class="p2-sw"
                :aria-checked="r.storeOnly"
                :aria-label="`Bara i butik: ${r.title}`"
                :title="r.storeOnly ? 'Säljs bara i butik – klicka för att tillåta köp online' : 'Går att köpa online – klicka för att bara sälja i butik'"
                :disabled="!canEditProducts || storeBusy[r.id]"
                @click="toggleStoreOnly(r)"
              >
                <span class="p2-sw-knob" />
              </button>
              <span style="font-size: 13px; font-weight: 500" :style="{ color: r.web ? 'var(--p2-ok)' : 'var(--p2-warn)' }">{{ r.web ? 'Syns ✓' : 'Syns inte' }}</span>
            </div>
            <div v-if="data && !rows.length" class="p2-empty" style="text-align: center">
              <p style="font-weight: 600; font-size: 16px; margin-bottom: 8px">Inga produkter matchar filtret</p>
              <button type="button" class="p2-btn p2-btn--sm p2-btn--outline" @click="clear">Rensa filter</button>
            </div>
          </div>
        </div>

        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; font-size: 14px; color: var(--p2-chip-text)">
          <span>Sida {{ data?.page ?? 1 }} av {{ pages }}</span>
          <div style="display: flex; gap: 6px">
            <button type="button" class="p2-btn p2-btn--sm" :disabled="page <= 1" @click="setQuery({ page: page <= 2 ? null : String(page - 1) }, false)">← Föregående</button>
            <button type="button" class="p2-btn p2-btn--sm" :disabled="page >= pages" @click="setQuery({ page: String(page + 1) }, false)">Nästa →</button>
          </div>
        </div>
      </section>
    </div>
    <dialog v-if="bulkOpen" open class="p2-dlg" aria-label="Massåtgärd">
      <div class="p2-dlg-box">
        <h2 class="p2-h2">{{ bulkTitle }} – {{ selCount }} {{ selCount === 1 ? 'produkt' : 'produkter' }}</h2>

        <template v-if="!bulk.results.length">
          <div v-if="bulk.action === 'tag'" class="p2-field"><label class="p2-label" for="bv">Tagg</label><input id="bv" v-model="bulk.value" class="p2-input" placeholder="t.ex. Warhammer"></div>
          <div v-if="bulk.action === 'status'" class="p2-field"><label class="p2-label" for="bv">Ny status</label>
            <select id="bv" v-model="bulk.value" class="p2-input"><option value="ACTIVE">Aktiv</option><option value="DRAFT">Utkast</option><option value="ARCHIVED">Arkiverad</option></select></div>
          <div v-if="bulk.action === 'pricePct'" class="p2-field"><label class="p2-label" for="bv">Ändra priset med (%)</label><input id="bv" v-model="bulk.value" type="number" step="1" class="p2-input p2-input--mono" placeholder="t.ex. -10 eller 5"><span class="p2-note">Avrundas till hela kronor. Gäller alla varianter.</span></div>
          <div v-if="bulk.action === 'storeOnly'" class="p2-field"><label class="p2-label" for="bv">Försäljning</label>
            <select id="bv" v-model="bulk.value" class="p2-input"><option value="on">Bara i butik (går inte att köpa online)</option><option value="off">Går att köpa online</option></select>
            <span class="p2-note">Produkterna syns kvar i webshopen med pris, men märks "Endast i butik" när de är på.</span></div>
          <p v-if="bulk.action === 'publish'" class="p2-note" style="font-size: 14px">Sätter produkterna till aktiva och publicerar dem på alla säljkanaler, även Butik Lyktan Headless. Produkter utan bild eller beskrivning hoppas över.</p>

          <div v-if="bulk.plans.length" class="p2-dlg-list">
            <p style="font-weight: 600">{{ willChange }} ändras, {{ bulk.plans.length - willChange }} hoppas över</p>
            <div v-for="pl in bulk.plans" :key="pl.id" class="p2-dlg-row">
              <span style="flex: 1 1 auto; min-width: 0">{{ pl.title }}</span>
              <span v-if="pl.skip" class="p2-note">{{ pl.skip }}</span>
              <span v-else class="p2-mono" style="font-size: 13px; white-space: nowrap">{{ pl.before }} → {{ pl.after }}</span>
            </div>
          </div>
          <p v-if="bulk.error" class="p2-banner p2-banner--error" role="alert">{{ bulk.error }}</p>

          <div style="display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end">
            <button type="button" class="p2-btn p2-btn--sm" @click="closeBulk">Avbryt</button>
            <button v-if="!bulk.plans.length" type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="bulk.busy || (bulk.action !== 'publish' && !bulk.value)" @click="bulkCall(false)">Visa vad som ändras</button>
            <button v-else type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="bulk.busy || !willChange" @click="bulkCall(true)">{{ bulk.busy ? 'Ändrar…' : `Bekräfta – ändra ${willChange}` }}</button>
          </div>
        </template>

        <template v-else>
          <p style="font-weight: 600">{{ bulk.results.filter((r) => r.ok).length }} av {{ bulk.results.length }} klara</p>
          <div class="p2-dlg-list">
            <div v-for="r in bulk.results" :key="r.id" class="p2-dlg-row">
              <span style="flex: 1 1 auto; min-width: 0">{{ r.title }}</span>
              <span class="p2-note" :style="{ color: r.ok ? 'var(--p2-ok)' : 'var(--p2-warn)' }">{{ r.ok ? (r.message ?? 'Klar') : r.message }}</span>
            </div>
          </div>
          <div style="display: flex; justify-content: flex-end"><button type="button" class="p2-btn p2-btn--sm p2-btn--primary" @click="closeBulk">Stäng</button></div>
        </template>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.p2-prods { display: flex; flex-direction: column; gap: 20px; }
.p2-tabs { display: flex; gap: 4px; overflow-x: auto; border-bottom: 1px solid var(--p2-line); scrollbar-width: thin; }
.p2-tab { font: inherit; font-size: 15px; font-weight: 500; min-height: 46px; padding: 0 16px; border: 0; border-bottom: 3px solid transparent; margin-bottom: -1px; background: transparent; color: var(--p2-chip-text); cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 8px; }
.p2-tab:hover { color: var(--p2-text); }
.p2-tab[aria-current='page'] { color: var(--p2-text); font-weight: 700; border-bottom-color: var(--p2-accent); }
.p2-tabcount { font-size: 12px; opacity: 0.7; }
.p2-pchip { font: inherit; font-size: 14px; min-height: 40px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--p2-input); background: #fff; color: var(--p2-text); cursor: pointer; display: inline-flex; align-items: center; gap: 8px; }
.p2-pchip[aria-pressed='true'] { background: var(--p2-text); color: #fff; border-color: var(--p2-text); }
.p2-filters { flex: 1 1 220px; max-width: 280px; display: flex; flex-direction: column; gap: 22px; padding: 18px 20px; overflow: visible; }
.p2-fs { border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.p2-fs legend { padding: 0 0 8px; }
.p2-check-row { display: flex; align-items: center; gap: 10px; min-height: 36px; font-size: 15px; cursor: pointer; }
.p2-check-row input, .p2-prow input[type='checkbox'] { width: 18px; height: 18px; accent-color: var(--p2-accent); margin: 0; }
.p2-bulk { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 12px; background: var(--p2-text); color: #fff; }
.p2-bulk button { font: inherit; font-size: 14px; min-height: 36px; padding: 0 12px; border-radius: 8px; border: 1px solid #55524c; background: transparent; color: #fff; cursor: pointer; }
.p2-bulk button:disabled { opacity: 0.6; cursor: not-allowed; }
.p2-prow { display: grid; grid-template-columns: 32px 52px minmax(0, 3fr) 92px minmax(0, 2fr) 70px 92px 84px 96px; gap: 14px; align-items: center; padding: 10px 18px; border-bottom: 1px solid var(--p2-line-soft); }
.p2-phead { font-size: 12px; color: var(--p2-mute); text-transform: uppercase; letter-spacing: 0.06em; border-bottom: 1px solid var(--p2-line); background: var(--p2-side); }
.p2-pimg { width: 44px; height: 44px; border-radius: 8px; background: #e9e6e0; border: 1px solid var(--p2-input); display: block; object-fit: cover; }
.p2-sw { position: relative; width: 44px; height: 26px; border-radius: 13px; border: 0; padding: 0; background: var(--p2-input); cursor: pointer; transition: background 0.15s; justify-self: start; }
.p2-sw[aria-checked='true'] { background: var(--p2-accent); }
.p2-sw:disabled { opacity: 0.55; cursor: not-allowed; }
.p2-sw-knob { position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25); transition: transform 0.15s; }
.p2-sw[aria-checked='true'] .p2-sw-knob { transform: translateX(18px); }
.p2-sw:focus-visible { outline: 3px solid var(--p2-accent); outline-offset: 2px; }
.p2-tag { font-size: 12px; padding: 2px 8px; border-radius: 6px; background: var(--p2-chip); color: var(--p2-chip-text); }
.p2-dlg { position: fixed; inset: 0; z-index: 50; width: 100%; height: 100%; margin: 0; padding: 16px; border: 0; background: rgba(26, 26, 26, 0.45); display: flex; align-items: center; justify-content: center; }
.p2-dlg-box { background: #fff; border-radius: 16px; padding: 24px; width: min(560px, 100%); max-height: 90vh; overflow: auto; display: flex; flex-direction: column; gap: 14px; color: var(--p2-text); }
.p2-dlg-list { display: flex; flex-direction: column; border: 1px solid var(--p2-line); border-radius: 12px; max-height: 280px; overflow: auto; padding: 10px 14px; gap: 4px; }
.p2-dlg-row { display: flex; gap: 12px; align-items: baseline; font-size: 14px; padding: 4px 0; border-bottom: 1px solid var(--p2-line-soft); }
</style>
