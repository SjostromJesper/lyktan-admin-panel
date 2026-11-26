<script setup lang="ts">
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Ordrar' })

type Order = {
  id: string
  name: string
  createdAt: string
  shipped: boolean
  customerName: string | null
  totalKr: number
  delivery: string
  pickup: boolean
  ready: boolean
  pickupBlockedAt: string | null
  address: string[]
  payment: string | null
  items: { title: string, variant: string | null, quantity: number }[]
  shopifyUrl: string
}

type Tab = 'pack' | 'sent' | 'all'

const route = useRoute()
const { data, error, status, refresh } = useFetch<{ orders: Order[] }>('/api/portal2/orders', { key: 'p2-orders' })

const tab = ref<Tab>(route.query.tab === 'alla' ? 'all' : route.query.tab === 'skickade' ? 'sent' : 'pack')
const selectedId = ref<string | null>(typeof route.query.order === 'string' ? route.query.order : null)
const picked = ref<Record<string, boolean>>({})

const tabs: { key: Tab, label: string }[] = [
  { key: 'pack', label: 'Att packa' },
  { key: 'sent', label: 'Skickade' },
  { key: 'all', label: 'Alla' }
]

const list = computed(() =>
  (data.value?.orders ?? []).filter((o) => tab.value === 'all' || (tab.value === 'pack' ? !o.shipped : o.shipped))
)

// Keep the selection valid: fall back to the first order of the visible list.
const selected = computed(() => list.value.find((o) => o.id === selectedId.value) ?? list.value[0] ?? null)

const stamp = (iso: string) => {
  const d = new Date(iso)
  const day = (x: Date) => x.toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
  const time = d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' })
  const now = new Date()
  if (day(d) === day(now)) return `idag ${time}`
  if (day(d) === day(new Date(now.getTime() - 86400000))) return `igår ${time}`
  return `${d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', timeZone: 'Europe/Stockholm' })} ${time}`
}
const kr = (n: number) => `${n.toLocaleString('sv-SE')} kr`
const itemName = (i: Order['items'][number]) => (i.variant ? `${i.title} – ${i.variant}` : i.title)
const pickKey = (o: Order, i: number) => `${o.id}:${i}`

const chipText = (o: Order) => (o.shipped ? (o.pickup ? 'Hämtad' : 'Skickad') : o.ready ? 'Redo för hämtning' : 'Att packa')

const busy = ref(false)
const actionError = ref('')

const tracking = ref('')

// Carrier status (Shipmondo; no secrets reach the browser).
const { data: carrierData } = useFetch<{ carriers: { id: string, label: string, configured: boolean, missingEnv: string[], environment: string | null }[] }>('/api/portal2/carriers', { server: false })
const shipInfo = computed(() => carrierData.value?.carriers.find((c) => c.id === 'shipmondo') ?? null)

// Books the shipment, creates the fulfillment (customer is e-mailed) and prints the label on the "Frakt" printer.
const makeLabel = async (order: Order) => {
  if (!window.confirm('Sändningen bokas via Shipmondo (PostNord), etiketten skrivs ut och kunden får ett mejl med spårning. Fortsätta?')) return
  busy.value = true
  actionError.value = ''
  try {
    const res = await $fetch<{ trackingNumber: string, labelZpl: string | null, labelPdf: string | null, warnings: string[] }>(`/api/portal2/orders/${order.id}/label`, { method: 'POST' })
    if (res.labelZpl) {
      await printZpl(res.labelZpl, `fraktsedel-${order.name.replace('#', '')}.zpl`, 'Frakt')
    } else if (res.labelPdf) {
      window.open(`data:application/pdf;base64,${res.labelPdf}`, '_blank')
    }
    if (res.warnings.length) actionError.value = res.warnings.join(' ')
    await refresh()
  } catch (err: any) {
    actionError.value = err?.data?.statusMessage || 'Kunde inte skapa fraktsedeln – inget har bokats.'
  } finally {
    busy.value = false
  }
}

const act = async (order: Order, action: 'ready-for-pickup' | 'picked-up' | 'ship', confirmText?: string) => {
  if (confirmText && !window.confirm(confirmText)) return
  busy.value = true
  actionError.value = ''
  try {
    await $fetch(`/api/portal2/orders/${order.id}/${action}`, { method: 'POST', body: action === 'ship' ? { trackingNumber: tracking.value } : undefined })
    tracking.value = ''
    await refresh()
  } catch (err: any) {
    actionError.value = err?.data?.statusMessage || 'Något gick fel – ordern är inte ändrad.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="p2-orders">
    <header class="p2-head" style="align-items: center">
      <h1 class="p2-h1">Ordrar</h1>
      <div class="p2-seg" role="group" aria-label="Filtrera ordrar">
        <button v-for="t in tabs" :key="t.key" type="button" :aria-pressed="tab === t.key" @click="tab = t.key">{{ t.label }}</button>
      </div>
    </header>

    <p v-if="error" class="p2-banner p2-banner--error" role="alert">Kunde inte hämta ordrar från Shopify. Försök ladda om sidan.</p>

    <div class="p2-split">
      <section class="p2-card" aria-label="Orderlista" style="flex: 2 1 380px">
        <button
          v-for="o in list"
          :key="o.id"
          type="button"
          class="p2-order-item"
          :class="{ 'is-on': selected?.id === o.id }"
          @click="selectedId = o.id"
        >
          <span class="p2-mono p2-mute" style="font-size: 14px; width: 60px">{{ o.name }}</span>
          <span style="flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px">
            <span style="font-weight: 600">{{ o.customerName ?? 'Okänd kund' }}</span>
            <span class="p2-note">{{ stamp(o.createdAt) }} · {{ kr(o.totalKr) }}</span>
          </span>
          <span class="p2-chip" :class="o.shipped || o.ready ? 'p2-chip--ok' : 'p2-chip--warn'">{{ chipText(o) }}</span>
        </button>
        <p v-if="status === 'pending'" class="p2-empty">Hämtar ordrar…</p>
        <p v-else-if="!list.length" class="p2-empty">Inget här just nu.</p>
      </section>

      <section v-if="selected" class="p2-card p2-card--pad" aria-label="Orderdetaljer" style="flex: 3 1 440px; gap: 22px; padding: 24px 26px">
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; align-items: baseline">
          <div style="display: flex; flex-direction: column; gap: 4px">
            <span class="p2-eyebrow">{{ selected.name }} · {{ stamp(selected.createdAt) }}</span>
            <h2 style="font-size: 24px; font-weight: 600">{{ selected.customerName ?? 'Okänd kund' }}</h2>
          </div>
          <span class="p2-chip" :class="selected.shipped || selected.ready ? 'p2-chip--ok' : 'p2-chip--warn'" style="font-size: 13px; padding: 4px 12px">
            {{ chipText(selected) }}
          </span>
        </div>

        <div style="display: flex; flex-direction: column; gap: 10px">
          <h3 style="font-size: 15px; font-weight: 600">Plocklista</h3>
          <label
            v-for="(item, i) in selected.items"
            :key="pickKey(selected, i)"
            class="p2-pick"
            :class="{ 'is-on': picked[pickKey(selected, i)] }"
          >
            <input v-model="picked[pickKey(selected, i)]" type="checkbox">
            <span style="flex: 1 1 auto">{{ itemName(item) }}</span>
            <span class="p2-mono p2-mute" style="font-size: 14px">{{ item.quantity }} st</span>
          </label>
        </div>

        <div class="p2-info-grid">
          <div class="p2-info">
            <span class="p2-note">Leverans</span>
            <span style="font-weight: 500">{{ selected.delivery }}</span>
            <span v-if="selected.pickup">Upphämtning i butiken</span>
            <span v-for="line in selected.address" :key="line">{{ line }}</span>
          </div>
          <div class="p2-info">
            <span class="p2-note">Betalning</span>
            <span style="font-weight: 500">{{ selected.payment ? `Betald via ${selected.payment}` : 'Betald' }}</span>
            <span>{{ kr(selected.totalKr) }}</span>
          </div>
        </div>

        <div style="display: flex; flex-wrap: wrap; gap: 10px; padding-top: 6px; border-top: 1px solid var(--p2-line)">
          <button v-if="selected.shipped" type="button" class="p2-btn p2-btn--ok" style="padding: 0 22px" disabled>
            {{ selected.pickup ? 'Hämtad ✓' : 'Skickad ✓' }}
          </button>
          <button
            v-else-if="selected.pickup && selected.ready"
            type="button"
            class="p2-btn p2-btn--primary"
            style="padding: 0 22px"
            :disabled="busy"
            @click="act(selected, 'picked-up')"
          >
            Markera hämtad
          </button>
          <template v-else-if="selected.pickup">
            <button
              type="button"
              class="p2-btn p2-btn--primary"
              style="padding: 0 22px"
              :disabled="busy || !!selected.pickupBlockedAt"
              @click="act(selected, 'ready-for-pickup', 'Kunden får ett mejl om att ordern är redo för hämtning. Fortsätta?')"
            >
              Meddela: klar för hämtning
            </button>
            <button v-if="selected.pickupBlockedAt" type="button" class="p2-btn" :disabled="busy" @click="act(selected, 'picked-up', 'Markera ordern som hämtad utan att kunden fått något mejl?')">
              Markera hämtad
            </button>
          </template>
          <template v-else>
            <button type="button" class="p2-btn p2-btn--primary" style="padding: 0 22px" :disabled="busy || !shipInfo?.configured" :title="shipInfo?.configured ? undefined : 'Shipmondo är inte konfigurerat'" @click="makeLabel(selected)">
              Skapa fraktsedel &amp; skicka
            </button>
            <input v-model="tracking" type="text" inputmode="text" placeholder="Spårningsnummer (valfritt)" aria-label="Spårningsnummer" class="p2-input p2-input--mono" style="flex: 1 1 220px; width: auto; min-height: 48px; font-size: 15px">
            <button
              type="button"
              class="p2-btn p2-btn--primary"
              style="padding: 0 22px"
              :disabled="busy"
              @click="act(selected, 'ship', 'Ordern markeras som skickad och kunden får ett mejl' + (tracking ? ' med spårningslänk' : '') + '. Fortsätta?')"
            >
              Markera skickad &amp; mejla kunden
            </button>
          </template>
          <button type="button" class="p2-btn" disabled title="Kommer senare">Skriv ut följesedel</button>
          <a :href="selected.shopifyUrl" target="_blank" rel="noopener" class="p2-btn" style="border: 0; font-size: 14px; padding: 0 6px; color: var(--p2-accent)">Öppna i Shopify</a>
        </div>
        <p v-if="selected.pickupBlockedAt && !selected.shipped" class="p2-banner" role="note">
          Ordern ligger på lagerplatsen "{{ selected.pickupBlockedAt }}", som saknar lokal upphämtning i Shopify – därför kan kunden inte meddelas därifrån. Flytta ordern till Butik Lyktan, så fungerar knappen. Du kan under tiden markera den som hämtad när kunden kommit.
        </p>
        <p v-if="!selected.pickup && !selected.shipped && shipInfo && !shipInfo.configured" class="p2-banner" role="note">
          Shipmondo är inte kopplat än – saknar miljövariablerna {{ shipInfo.missingEnv.join(', ') }}. Under tiden kan du skriva spårningsnumret från en vanlig fraktsedel och trycka "Markera skickad".
        </p>
        <p v-else-if="shipInfo?.environment === 'test' && !selected.pickup" class="p2-note">Shipmondo körs mot testmiljön – sändningar bokas inte på riktigt.</p>
        <p v-if="actionError" class="p2-banner p2-banner--error" role="alert">{{ actionError }}</p>
        <span class="p2-note" style="margin-top: -10px">
          Fraktsedel skapas med knappen ovan när Shipmondo är kopplat. Annars: skriv spårningsnumret från en vanlig fraktsedel.
        </span>
      </section>
    </div>
  </div>
</template>

<style scoped>
.p2-orders { display: flex; flex-direction: column; gap: 24px; }
.p2-order-item {
  font: inherit; width: 100%; text-align: left; display: flex; align-items: center; gap: 14px; padding: 16px 20px;
  border: 0; border-bottom: 1px solid var(--p2-line-soft); border-left: 3px solid transparent;
  background: #fff; cursor: pointer; color: var(--p2-text);
}
.p2-order-item.is-on { background: var(--p2-side); border-left-color: var(--p2-accent); }
.p2-pick {
  display: flex; align-items: center; gap: 12px; min-height: 44px; padding: 0 14px;
  border: 1px solid var(--p2-line); border-radius: 10px; cursor: pointer; background: #fff;
}
.p2-pick.is-on { background: var(--p2-side); }
.p2-pick input { width: 20px; height: 20px; accent-color: var(--p2-accent); margin: 0; }
.p2-info-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.p2-info { display: flex; flex-direction: column; gap: 4px; font-size: 14px; }
@media (max-width: 520px) { .p2-info-grid { grid-template-columns: 1fr; } }
</style>
