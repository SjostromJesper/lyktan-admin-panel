<script setup lang="ts">
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Idag' })

const { user } = useUserSession()
const { canViewWebshopOrders, canViewProducts } = usePermissions()

type Order = { id: string, name: string, shipped: boolean, customerName: string | null, delivery: string, pickup: boolean, items: { title: string, quantity: number }[] }
type Today = {
  sales: { count: number, totalKr: number } | null
  lowStock: { variantId: string, inventoryItemId: string, name: string, quantity: number }[] | null
  drafts: { id: string, title: string, info: string, ready: boolean, shopifyUrl: string }[] | null
}

const { data: ordersData, error: ordersError } = useFetch<{ orders: Order[] }>('/api/portal2/orders', {
  key: 'p2-orders',
  immediate: canViewWebshopOrders.value
})
const { data: today, error: todayError } = useFetch<Today>('/api/portal2/today')

const toPack = computed(() => (ordersData.value?.orders ?? []).filter((o) => !o.shipped))
const lowStock = computed(() => today.value?.lowStock ?? [])
const drafts = computed(() => today.value?.drafts ?? [])

// +/− updates the screen at once and saves to Shopify after a short pause,
// sending the summed change (one call per burst of clicks).
const { canEditProducts } = usePermissions()
const shown = ref<Record<string, number>>({})
const pending = ref<Record<string, number>>({})
const saving = ref<Record<string, boolean>>({})
const stockError = ref('')
const timers: Record<string, ReturnType<typeof setTimeout>> = {}

type StockRow = { variantId: string, inventoryItemId: string, name: string, quantity: number }
const qty = (v: StockRow) => shown.value[v.variantId] ?? v.quantity

const flush = async (v: StockRow) => {
  const delta = pending.value[v.variantId] ?? 0
  if (!delta) return
  pending.value = { ...pending.value, [v.variantId]: 0 }
  saving.value = { ...saving.value, [v.variantId]: true }
  try {
    const res = await $fetch<{ quantity: number }>('/api/portal2/stock-adjust', { method: 'POST', body: { inventoryItemId: v.inventoryItemId, delta } })
    shown.value = { ...shown.value, [v.variantId]: res.quantity + (pending.value[v.variantId] ?? 0) }
    stockError.value = ''
  } catch (err: any) {
    // Roll the screen back to what Shopify really has.
    shown.value = { ...shown.value, [v.variantId]: qty(v) - delta }
    stockError.value = err?.data?.statusMessage || 'Kunde inte spara lagret.'
  } finally {
    saving.value = { ...saving.value, [v.variantId]: false }
  }
}

const adjust = (v: StockRow, delta: number) => {
  if (qty(v) + delta < 0) return
  shown.value = { ...shown.value, [v.variantId]: qty(v) + delta }
  pending.value = { ...pending.value, [v.variantId]: (pending.value[v.variantId] ?? 0) + delta }
  clearTimeout(timers[v.variantId])
  timers[v.variantId] = setTimeout(() => flush(v), 700)
}

const firstName = computed(() => {
  const local = String((user.value as any)?.email ?? '').split('@')[0] ?? ''
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : ''
})
const dateLabel = new Date().toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Stockholm' })
const dateText = dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1)
const hour = Number(new Date().toLocaleString('sv-SE', { hour: 'numeric', hour12: false, timeZone: 'Europe/Stockholm' }))
const greeting = hour < 10 ? 'God morgon' : hour < 18 ? 'Hej' : 'God kväll'

const kr = (n: number) => `${n.toLocaleString('sv-SE')} kr`
const itemsText = (items: Order['items']) => items.map((i) => `${i.quantity} × ${i.title}`).join(', ')

const tiles = computed(() => [
  canViewWebshopOrders.value && { label: 'Att packa', value: ordersData.value ? String(toPack.value.length) : '…', cta: 'Packa nu', to: '/portal-2/ordrar' },
  canViewProducts.value && { label: 'Lågt lager', value: today.value?.lowStock ? String(lowStock.value.length) : '…', cta: 'Fyll på', to: '#lager' },
  canViewProducts.value && { label: 'Utkast att granska', value: today.value?.drafts ? String(drafts.value.length) : '…', cta: 'Granska', to: '#utkast' },
  canViewWebshopOrders.value && { label: 'Sålt i webshop idag', value: today.value?.sales ? kr(today.value.sales.totalKr) : '…', cta: 'Se ordrar', to: '/portal-2/ordrar?tab=alla' }
].filter(Boolean) as { label: string, value: string, cta: string, to: string }[])
</script>

<template>
  <div class="p2-page">
    <header class="p2-head">
      <div class="p2-head-text">
        <span class="p2-eyebrow">{{ dateText }}</span>
        <h1 class="p2-h1" style="font-size: 40px">{{ greeting }}{{ firstName ? `, ${firstName}` : '' }}</h1>
      </div>
      <NuxtLink v-if="canViewProducts" to="/portal-2/produkter/ny" class="p2-btn p2-btn--primary p2-btn--pill">+ Ny produkt</NuxtLink>
    </header>

    <p v-if="ordersError || todayError" class="p2-banner p2-banner--error" role="alert">
      Kunde inte hämta allt från Shopify just nu. Försök ladda om sidan.
    </p>

    <section class="p2-tiles" aria-label="Att göra">
      <NuxtLink v-for="t in tiles" :key="t.label" :to="t.to" class="p2-tile">
        <span class="p2-tile-label">{{ t.label }}</span>
        <span class="p2-tile-value">{{ t.value }}</span>
        <span class="p2-tile-cta">{{ t.cta }}</span>
      </NuxtLink>
    </section>

    <div class="p2-split">
      <section v-if="canViewWebshopOrders" class="p2-card" style="flex: 3 1 480px">
        <div class="p2-card-head">
          <h2 class="p2-h2">Att packa</h2>
          <NuxtLink to="/portal-2/ordrar">Alla ordrar</NuxtLink>
        </div>
        <div v-for="o in toPack.slice(0, 8)" :key="o.id" class="p2-row p2-pack-row">
          <span class="p2-mono p2-mute" style="width: 56px; font-size: 14px">{{ o.name }}</span>
          <div class="p2-pack-main">
            <span style="font-weight: 600">{{ o.customerName ?? 'Okänd kund' }}</span>
            <span class="p2-mute" style="font-size: 14px">{{ itemsText(o.items) }}</span>
          </div>
          <span class="p2-chip" style="font-size: 13px">{{ o.delivery }}</span>
          <NuxtLink :to="`/portal-2/ordrar?order=${o.id}`" class="p2-btn p2-btn--sm p2-btn--outline">
            {{ o.pickup ? 'Klar för hämtning' : 'Skicka' }}
          </NuxtLink>
        </div>
        <p v-if="ordersData && !toPack.length" class="p2-empty">Inget att packa just nu.</p>
        <p v-else-if="!ordersData && !ordersError" class="p2-empty">Hämtar ordrar…</p>
        <div class="p2-card-foot">Fraktsedeln skapas tills vidare på vanligt sätt. Skriv in spårningsnumret på orderns sida.</div>
      </section>

      <div class="p2-stack" style="flex: 2 1 320px; gap: 24px">
        <section v-if="canViewProducts" id="lager" class="p2-card">
          <div class="p2-card-head">
            <h2 class="p2-h2">Lågt lager</h2>
            <span class="p2-note">2 st eller färre</span>
          </div>
          <div v-for="v in lowStock" :key="v.variantId" class="p2-row p2-stock-row">
            <span class="p2-stock-name">{{ v.name }}</span>
            <button type="button" class="p2-btn p2-btn--step" aria-label="Minska lager" :disabled="!canEditProducts || qty(v) === 0" @click="adjust(v, -1)">−</button>
            <span class="p2-mono p2-stock-qty" :style="{ color: qty(v) === 0 ? 'var(--p2-danger)' : undefined, opacity: saving[v.variantId] ? 0.5 : 1 }">{{ qty(v) }}</span>
            <button type="button" class="p2-btn p2-btn--step" aria-label="Öka lager" :disabled="!canEditProducts" @click="adjust(v, 1)">+</button>
          </div>
          <p v-if="today?.lowStock && !lowStock.length" class="p2-empty">Allt har bra lager.</p>
          <p v-else-if="!today && !todayError" class="p2-empty">Hämtar lager…</p>
          <p v-if="stockError" class="p2-banner p2-banner--error" role="alert" style="margin: 12px 22px">{{ stockError }}</p>
          <div class="p2-card-foot">Ändringar sparas i Shopify en kort stund efter sista klicket.</div>
        </section>

        <section v-if="canViewProducts" id="utkast" class="p2-card">
          <div class="p2-card-head">
            <h2 class="p2-h2">Utkast att granska</h2>
          </div>
          <div v-for="u in drafts" :key="u.id" class="p2-row p2-draft-row">
            <div style="flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column">
              <span style="font-weight: 500">{{ u.title }}</span>
              <span class="p2-note" :style="{ color: u.ready ? 'var(--p2-ok)' : undefined }">{{ u.info }}</span>
            </div>
            <a :href="u.shopifyUrl" target="_blank" rel="noopener" style="font-size: 14px; font-weight: 600">Granska</a>
          </div>
          <p v-if="today?.drafts && !drafts.length" class="p2-empty">Inga utkast att granska.</p>
          <p v-else-if="!today && !todayError" class="p2-empty">Hämtar utkast…</p>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.p2-page { display: flex; flex-direction: column; gap: 28px; }
.p2-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 14px; }
.p2 a.p2-tile { display: flex; flex-direction: column; gap: 6px; padding: 18px 20px; border: 1px solid var(--p2-line); border-radius: 14px; text-decoration: none; color: var(--p2-text); background: #fff; }
.p2 a.p2-tile:hover { border-color: var(--p2-input); color: var(--p2-text); }
.p2-tile-label { font-size: 14px; color: var(--p2-mute); }
.p2-tile-value { font-size: 36px; font-weight: 600; line-height: 1; }
.p2-tile-cta { font-size: 13px; color: var(--p2-accent); font-weight: 500; }
.p2-row { border-bottom: 1px solid var(--p2-line-soft); }
.p2-pack-row { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; padding: 16px 22px; }
.p2-pack-main { flex: 1 1 220px; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.p2-stock-row { display: flex; align-items: center; gap: 12px; padding: 10px 22px; }
.p2-stock-name { flex: 1 1 auto; min-width: 0; }
.p2-stock-qty { font-size: 16px; width: 28px; text-align: center; font-weight: 500; }
.p2-draft-row { display: flex; align-items: center; gap: 12px; padding: 12px 22px; }
</style>
