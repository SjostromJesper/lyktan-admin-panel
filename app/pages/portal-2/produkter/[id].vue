<script setup lang="ts">
// Edit an existing product (title, description, tags, vendor, price, EAN, cost, status, stock).
// Bara ändrade fält skickas, så att en lagerändring inte skriver om t.ex. beskrivningen.
definePageMeta({ layout: 'portal2' })

type Product = {
  id: string, title: string, titleEn: string, handle: string, status: string, vendor: string, tags: string[], web: boolean, storeOnly: boolean
  descriptionHtml: string, hasSwedishDescription: boolean, collections: string[], images: { url: string, alt: string | null }[]
  variants: { title: string | null, sku: string | null, barcode: string | null, price: number, stock: number | null, tracked: boolean, inventoryItemId: string | null, cost: number | null }[]
  shopifyUrl: string
}

const route = useRoute()
const plainText = (html: string) => html.replace(/<\/p>\s*<p>/gi, '\n\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim()
const { data: product, error, refresh } = await useFetch<Product>(`/api/portal2/products/${route.params.id}`)
const { canEditProducts } = usePermissions()

const form = reactive({ title: '', description: '', tags: '', vendor: '', price: 0 as number | string, barcode: '', cost: '' as number | string, status: 'ACTIVE', storeOnly: false })
// Nytt lagersaldo per variant, och värdena som visades när sidan fylldes i (för att se vad som ändrats).
const stock = reactive<Record<string, number | string>>({})
let original: Record<string, unknown> = {}
let originalStock: Record<string, number> = {}
const fill = () => {
  const p = product.value
  if (!p) return
  form.title = p.title
  form.description = plainText(p.descriptionHtml)
  form.tags = p.tags.join(', ')
  form.vendor = p.vendor
  form.status = p.status
  form.storeOnly = p.storeOnly
  const v = p.variants[0]
  form.price = v?.price ?? 0
  form.barcode = v?.barcode ?? ''
  form.cost = v?.cost == null ? '' : Math.round(v.cost)
  original = { ...form }
  originalStock = {}
  for (const item of p.variants) {
    if (!item.tracked || !item.inventoryItemId) continue
    originalStock[item.inventoryItemId] = item.stock ?? 0
    stock[item.inventoryItemId] = item.stock ?? 0
  }
}
const saving = ref(false)
const saved = ref(false)
const errorText = ref('')
const warnings = ref<string[]>([])
const single = computed(() => (product.value?.variants.length ?? 0) === 1)

const step = (id: string, by: number) => { stock[id] = Math.max(0, (Number(stock[id]) || 0) + by) }

const changedFields = () => {
  const changed = (key: keyof typeof form) => form[key] !== original[key]
  const body: Record<string, unknown> = {}
  if (changed('title')) body.title = form.title
  if (changed('description')) body.description = form.description
  if (changed('tags')) body.tags = form.tags.split(',').map((t) => t.trim()).filter(Boolean)
  if (changed('vendor')) body.vendor = form.vendor
  if (changed('status')) body.status = form.status
  if (changed('storeOnly')) body.storeOnly = form.storeOnly
  if (single.value) {
    if (changed('price')) body.price = Number(form.price)
    if (changed('barcode')) body.barcode = form.barcode
    if (changed('cost') && form.cost !== '') body.cost = Number(form.cost)
  }
  return body
}

// Lagret ändras med skillnaden mot det visade saldot, så att ett köp under tiden inte skrivs över.
const stockChanges = () => Object.entries(originalStock).map(([inventoryItemId, before]) => {
  const typed = stock[inventoryItemId]
  const after = typed === '' ? NaN : Number(typed)
  if (!Number.isInteger(after) || after < 0) throw new Error('Lagret måste vara ett heltal, 0 eller högre.')
  return { inventoryItemId, delta: after - before }
}).filter((c) => c.delta !== 0)

const save = async () => {
  saving.value = true
  saved.value = false
  errorText.value = ''
  warnings.value = []
  const quantities: Record<string, number> = {}
  let wrote = false
  try {
    const changes = stockChanges()
    const body = changedFields()
    if (Object.keys(body).length) {
      const res = await $fetch<{ warnings: string[] }>(`/api/portal2/products/${route.params.id}`, { method: 'PATCH', body })
      warnings.value = res.warnings
      wrote = true
    }
    for (const change of changes) {
      const res = await $fetch<{ quantity: number }>('/api/portal2/stock-adjust', { method: 'POST', body: change })
      quantities[change.inventoryItemId] = res.quantity
      wrote = true
    }
    await reload(quantities)
    saved.value = true
  } catch (err: any) {
    const message = err?.data?.statusMessage || (err?.data ? '' : err?.message)
    errorText.value = wrote ? `Bara en del sparades. ${message || 'Kontrollera värdena och försök igen.'}` : message || 'Kunde inte spara – inget har ändrats.'
    // Visa vad Shopify har nu, så att ett nytt försök inte lägger på samma ändring igen.
    if (wrote) await reload(quantities)
  } finally {
    saving.value = false
  }
}

// Shopify kan släpa någon sekund, så saldot som ändringen gav går före det omlästa.
const reload = async (quantities: Record<string, number>) => {
  await refresh()
  const p = product.value
  if (p) product.value = { ...p, variants: p.variants.map((v) => ({ ...v, stock: quantities[v.inventoryItemId ?? ''] ?? v.stock })) }
  fill()
}
useHead({ title: computed(() => `Lyktan Admin – ${product.value?.title ?? 'Produkt'}`) })

const plain = plainText
const kr = (n: number) => `${n.toLocaleString('sv-SE')} kr`
const first = computed(() => product.value?.variants[0])
fill()

const checks = computed(() => {
  const p = product.value
  if (!p) return []
  return [
    { ok: p.web, label: p.web ? 'Syns på butiklyktan.se' : 'Syns inte på butiklyktan.se', sub: 'Publiceras till alla kanaler, även Headless' },
    { ok: true, label: p.storeOnly ? 'Säljs bara i butik' : 'Går att köpa online', sub: p.storeOnly ? 'Märks "Endast i butik" i webshopen' : 'Kan läggas i kundvagnen på butiklyktan.se' },
    { ok: p.collections.length > 0, label: p.collections.length ? `Kollektion: ${p.collections.join(', ')}` : 'Ingen kollektion', sub: 'Väljs utifrån kategori' },
    { ok: p.images.length > 0, label: p.images.length ? `${p.images.length} bild${p.images.length > 1 ? 'er' : ''}` : 'Bild saknas', sub: 'Minst en bild krävs' },
    { ok: p.hasSwedishDescription, label: p.hasSwedishDescription ? 'Svensk beskrivning finns' : 'Svensk beskrivning saknas', sub: 'Svensk text krävs' }
  ]
})
</script>

<template>
  <div class="p2-newprod">
    <header class="p2-head" style="align-items: center">
      <div class="p2-head-text">
        <NuxtLink to="/portal-2/produkter" style="font-size: 14px">← Alla produkter</NuxtLink>
        <h1 class="p2-h1">{{ product?.title ?? 'Produkt' }}</h1>
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 10px">
        <a v-if="product" :href="product.shopifyUrl" target="_blank" rel="noopener" class="p2-btn">Öppna i Shopify</a>
        <button type="button" class="p2-btn p2-btn--primary" style="padding: 0 22px" :disabled="saving || !canEditProducts" @click="save">{{ saving ? 'Sparar…' : saved ? 'Sparat ✓' : 'Spara ändringar' }}</button>
      </div>
    </header>

    <p v-if="error" class="p2-banner p2-banner--error" role="alert">Produkten kunde inte hämtas.</p>
    <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}</p>
    <p v-for="w in warnings" :key="w" class="p2-banner">{{ w }}</p>

    <div v-if="product" class="p2-split">
      <div class="p2-stack" style="flex: 3 1 480px">
        <section class="p2-card p2-card--pad" style="gap: 18px">
          <div class="p2-field">
            <label class="p2-label" for="ean">EAN / streckkod</label>
            <input id="ean" v-model="form.barcode" :disabled="!single" class="p2-input p2-input--mono" style="font-size: 15px">
          </div>
          <div class="p2-field">
            <label class="p2-label" for="titel">Namn</label>
            <input id="titel" v-model="form.title" class="p2-input">
            <span v-if="product.titleEn !== product.title" class="p2-note">Engelsk titel: {{ product.titleEn }}</span>
          </div>
          <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px">
            <div class="p2-field"><label class="p2-label" for="vendor">Leverantör</label><input id="vendor" v-model="form.vendor" class="p2-input" style="min-height: 44px; font-size: 15px"></div>
            <div class="p2-field"><label class="p2-label" for="status">Status</label><select id="status" v-model="form.status" class="p2-input" style="min-height: 44px; font-size: 15px"><option value="ACTIVE">Aktiv</option><option value="DRAFT">Utkast</option><option value="ARCHIVED">Arkiverad</option></select></div>
          </div>
          <div class="p2-field">
            <label class="p2-label" for="tags">Taggar</label>
            <input id="tags" v-model="form.tags" class="p2-input" style="min-height: 44px; font-size: 15px" placeholder="Separera med komma">
          </div>
          <label style="display: flex; gap: 12px; align-items: flex-start; cursor: pointer; padding: 14px 16px; background: var(--p2-side); border-radius: 12px">
            <input v-model="form.storeOnly" type="checkbox" style="width: 20px; height: 20px; margin-top: 2px; accent-color: var(--p2-accent)">
            <span style="display: flex; flex-direction: column; gap: 2px">
              <span style="font-weight: 600">Säljs bara i butik</span>
              <span class="p2-note">Produkten syns kvar i webshopen med bild och pris, men märks "Endast i butik" och går inte att lägga i kundvagnen.</span>
            </span>
          </label>
        </section>

        <section class="p2-card p2-card--pad">
          <h2 class="p2-h2">Pris och lager</h2>
          <div v-if="single" style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px">
            <div class="p2-field"><label class="p2-label" for="cost">Inköpspris</label><input id="cost" v-model="form.cost" type="number" min="0" class="p2-input p2-input--mono"></div>
            <div class="p2-field"><label class="p2-label" for="price">Pris (kr)</label><input id="price" v-model="form.price" type="number" min="0" class="p2-input p2-input--mono"></div>
            <div class="p2-field">
              <label class="p2-label" for="stock">Lager (st)</label>
              <div v-if="first?.tracked && first.inventoryItemId" class="p2-stock">
                <button type="button" class="p2-btn" aria-label="Minska lagret" :disabled="!canEditProducts || Number(stock[first.inventoryItemId]) <= 0" @click="step(first.inventoryItemId, -1)">−</button>
                <input id="stock" v-model="stock[first.inventoryItemId]" type="number" min="0" step="1" inputmode="numeric" class="p2-input p2-input--mono" :disabled="!canEditProducts">
                <button type="button" class="p2-btn" aria-label="Öka lagret" :disabled="!canEditProducts" @click="step(first.inventoryItemId, 1)">+</button>
              </div>
              <span v-else class="p2-note">Lagret spåras inte för den här produkten.</span>
            </div>
          </div>
          <template v-else>
            <p class="p2-note">Produkten har flera varianter. Lagret ändras här, pris och EAN i Shopify.</p>
            <div v-for="(v, i) in product.variants" :key="i" style="display: grid; grid-template-columns: minmax(0, 2fr) repeat(3, minmax(0, 1fr)); gap: 14px; align-items: end">
              <div class="p2-field"><span class="p2-note">{{ v.title ?? 'Variant' }} · SKU</span><span class="p2-mono">{{ v.sku || '–' }}</span></div>
              <div class="p2-field"><span class="p2-note">Inköpspris</span><span class="p2-mono">{{ v.cost == null ? '–' : kr(Math.round(v.cost)) }}</span></div>
              <div class="p2-field"><span class="p2-note">Pris</span><span class="p2-mono">{{ kr(v.price) }}</span></div>
              <div class="p2-field">
                <label class="p2-note" :for="`stock-${i}`">Lager (st)</label>
                <input v-if="v.tracked && v.inventoryItemId" :id="`stock-${i}`" v-model="stock[v.inventoryItemId]" type="number" min="0" step="1" inputmode="numeric" class="p2-input p2-input--mono" :disabled="!canEditProducts">
                <span v-else class="p2-note">Spåras inte</span>
              </div>
            </div>
          </template>
        </section>

        <section class="p2-card p2-card--pad" style="gap: 12px">
          <h2 class="p2-h2">Beskrivning</h2>
          <textarea v-model="form.description" rows="6" class="p2-input" style="font-size: 15px" />
          <span class="p2-note">{{ product.hasSwedishDescription ? 'Visar den svenska texten.' : 'Ingen svensk översättning – visar grundtexten.' }}</span>
        </section>
      </div>

      <aside class="p2-stack" style="flex: 2 1 300px">
        <section class="p2-card p2-card--pad" style="gap: 12px">
          <h2 class="p2-h2">Bilder</h2>
          <div v-if="product.images.length" class="p2-thumbs">
            <div v-for="img in product.images" :key="img.url" class="p2-thumb"><img :src="img.url" :alt="img.alt ?? ''"></div>
          </div>
          <p v-else class="p2-note">Inga bilder.</p>
        </section>
        <section class="p2-card p2-card--pad" style="gap: 12px">
          <h2 class="p2-h2">Status</h2>
          <div v-for="k in checks" :key="k.label" style="display: flex; gap: 12px; align-items: flex-start">
            <span class="p2-check" :class="k.ok ? 'is-ok' : 'is-todo'" aria-hidden="true">{{ k.ok ? '✓' : '!' }}</span>
            <div style="display: flex; flex-direction: column; gap: 2px"><span style="font-weight: 500">{{ k.label }}</span><span class="p2-note">{{ k.sub }}</span></div>
          </div>
        </section>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.p2-newprod { display: flex; flex-direction: column; gap: 24px; }
.p2-stock { display: flex; gap: 6px; }
.p2-stock .p2-btn { flex: none; width: 44px; min-height: 48px; padding: 0; justify-content: center; font-size: 20px; }
.p2-stock input { min-width: 0; text-align: center; }
.p2-thumbs { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; }
.p2-thumb { aspect-ratio: 1; border-radius: 10px; overflow: hidden; border: 1px solid var(--p2-line); }
.p2-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.p2-check { flex: none; width: 22px; height: 22px; border-radius: 50%; color: #fff; font-size: 13px; display: flex; align-items: center; justify-content: center; margin-top: 1px; }
.p2-check.is-ok { background: var(--p2-ok); }
.p2-check.is-todo { background: var(--p2-warn); }
</style>
