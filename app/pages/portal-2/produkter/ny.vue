<script setup lang="ts">
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Ny produkt' })

// Category → Shopify collection (the mapping itself lives on the server).
const CATEGORIES = ['Brädspel', 'Miniatyrspel', 'Rollspel', 'Tillbehör'] as const

const MARKUP = 1.45
const VAT = 1.25

const ean = ref('')
const title = ref('')
const category = ref<(typeof CATEGORIES)[number]>('Brädspel')
const purchase = ref<number | string>(200)
const stock = ref<number | string>(1)
const storeOnly = ref(false)
const description = ref('')
const images = ref<{ url: string, name: string, file?: File }[]>([])
const imageLink = ref('')
const dragging = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

const purchaseNum = computed(() => Number(purchase.value) || 0)
const price = computed(() => Math.round(purchaseNum.value * MARKUP * VAT))
const fmt = (n: number) => n.toLocaleString('sv-SE')

const addFiles = (files: FileList | File[]) => {
  for (const file of Array.from(files)) {
    if (file.type.startsWith('image/')) images.value.push({ url: URL.createObjectURL(file), name: file.name, file })
  }
}
const onDrop = (e: DragEvent) => {
  dragging.value = false
  if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files)
}
const onPick = (e: Event) => {
  const input = e.target as HTMLInputElement
  if (input.files?.length) addFiles(input.files)
  input.value = ''
}
const addLink = () => {
  const url = imageLink.value.trim()
  if (/^https:\/\//i.test(url)) {
    images.value.push({ url, name: url })
    imageLink.value = ''
  }
}
const removeImage = (i: number) => images.value.splice(i, 1)

const checks = computed(() => [
  { ok: true, label: 'Syns på butiklyktan.se', sub: 'Publiceras alltid till alla kanaler, även Headless' },
  { ok: true, label: `Kollektion: ${category.value}`, sub: 'Väljs automatiskt utifrån kategori' },
  images.value.length
    ? { ok: true, label: `${images.value.length} bild${images.value.length > 1 ? 'er' : ''}`, sub: 'Minst en bild krävs' }
    : { ok: false, label: 'Bild saknas', sub: 'Minst en bild krävs' },
  description.value.trim()
    ? { ok: true, label: 'Beskrivning finns', sub: 'Svensk text krävs' }
    : { ok: false, label: 'Beskrivning saknas', sub: 'Svensk text krävs' }
])
// Publishing is blocked until an image and a Swedish description exist.
const canPublish = computed(() => images.value.length > 0 && description.value.trim().length > 0)
const canSave = computed(() => title.value.trim().length > 0 && price.value > 0)

type Saved = { id: string, adminUrl: string, status: 'DRAFT' | 'ACTIVE', published: boolean, publishError: string | null, warnings: string[] }
const busy = ref<'draft' | 'publish' | null>(null)
const saved = ref<Saved | null>(null)
const errorText = ref('')
// After the first save the form is locked: the saved product is what gets published.
const locked = computed(() => saved.value !== null)

const submit = async (publish: boolean) => {
  errorText.value = ''
  busy.value = publish ? 'publish' : 'draft'

  try {
    if (saved.value) {
      // Draft already exists — only publish it.
      await $fetch(`/api/portal2/products/${saved.value.id}/publish`, { method: 'POST' })
      saved.value = { ...saved.value, status: 'ACTIVE', published: true, publishError: null }
      return
    }

    const form = new FormData()
    form.append('title', title.value.trim())
    form.append('description', description.value.trim())
    form.append('category', category.value)
    form.append('ean', ean.value.trim())
    form.append('priceKr', String(price.value))
    form.append('purchaseKr', String(purchaseNum.value || ''))
    form.append('stock', String(Number(stock.value) || 0))
    form.append('publish', String(publish))
    form.append('storeOnly', String(storeOnly.value))
    for (const img of images.value) {
      if (img.file) form.append('images', img.file, img.file.name)
      else form.append('imageUrls', img.url)
    }

    const res = await $fetch<{ product: { id: string, adminUrl: string }, status: Saved['status'], published: boolean, publishError: string | null, warnings: string[] }>('/api/portal2/products', { method: 'POST', body: form })
    saved.value = { id: res.product.id, adminUrl: res.product.adminUrl, status: res.status, published: res.published, publishError: res.publishError, warnings: res.warnings }
  } catch (err: any) {
    errorText.value = err?.data?.statusMessage || 'Något gick fel – inget har ändrats.'
  } finally {
    busy.value = null
  }
}

const reset = () => {
  saved.value = null
  errorText.value = ''
  ean.value = ''
  title.value = ''
  purchase.value = 200
  stock.value = 1
  storeOnly.value = false
  description.value = ''
  images.value = []
}
</script>

<template>
  <div class="p2-newprod">
    <header class="p2-head" style="align-items: center">
      <div class="p2-head-text">
        <NuxtLink to="/portal-2/produkter" style="font-size: 14px">← Alla produkter</NuxtLink>
        <h1 class="p2-h1">Ny produkt</h1>
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 10px">
        <button v-if="!saved" type="button" class="p2-btn" :disabled="!canSave || busy !== null" @click="submit(false)">
          {{ busy === 'draft' ? 'Sparar…' : 'Spara utkast' }}
        </button>
        <button
          v-if="!saved || !saved.published"
          type="button"
          class="p2-btn p2-btn--primary"
          style="padding: 0 22px"
          :disabled="(!saved && !(canSave && canPublish)) || busy !== null"
          :title="canPublish ? undefined : 'Lägg till bild och beskrivning först'"
          @click="submit(true)"
        >
          {{ busy === 'publish' ? 'Publicerar…' : 'Publicera' }}
        </button>
        <button v-else type="button" class="p2-btn p2-btn--ok" style="padding: 0 22px" disabled>Publicerad ✓</button>
      </div>
    </header>

    <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}</p>

    <div v-if="saved" class="p2-banner" :class="{ 'p2-banner--error': saved.publishError }" role="status">
      <template v-if="saved.published">Produkten är publicerad på alla säljkanaler, även "Butik Lyktan Headless".</template>
      <template v-else-if="saved.publishError">Utkastet är sparat men publiceringen misslyckades: {{ saved.publishError }}. Tryck Publicera för att försöka igen.</template>
      <template v-else>Utkastet är sparat i Shopify. Tryck Publicera när du är klar. Formuläret är låst – ändra i Shopify om något ska rättas.</template>
      <a :href="saved.adminUrl" target="_blank" rel="noopener">Öppna i Shopify</a>
      · <button type="button" style="font: inherit; border: 0; background: none; color: var(--p2-accent); cursor: pointer; padding: 0; text-decoration: underline" @click="reset">Ny produkt</button>
      <ul v-if="saved.warnings.length" style="margin: 8px 0 0; padding-left: 18px">
        <li v-for="w in saved.warnings" :key="w">{{ w }}</li>
      </ul>
    </div>

    <div class="p2-split">
      <div class="p2-stack" style="flex: 3 1 480px">
        <section class="p2-card p2-card--pad" style="gap: 18px">
          <div class="p2-field">
            <label class="p2-label" for="ean">EAN / streckkod</label>
            <div style="display: flex; gap: 10px; flex-wrap: wrap">
              <input id="ean" v-model="ean" :disabled="locked" type="text" inputmode="numeric" placeholder="Skanna eller skriv" class="p2-input p2-input--mono" style="flex: 1 1 220px; width: auto; font-size: 15px">
              <!-- TODO(fas 2+): fetch name, publisher, images and a Swedish description from an EAN lookup. -->
              <button type="button" class="p2-btn p2-btn--sm p2-btn--outline" style="min-height: 48px" disabled title="Kommer senare">Hämta info automatiskt</button>
            </div>
            <span class="p2-note">Fyller i namn, förlag, bilder och en svensk beskrivning som du sen granskar.</span>
          </div>
          <div class="p2-field">
            <label class="p2-label" for="titel">Namn</label>
            <input id="titel" v-model="title" :disabled="locked" type="text" placeholder="[Produktnamn]" class="p2-input">
          </div>
          <div class="p2-field" style="gap: 8px">
            <span class="p2-label">Kategori</span>
            <div role="group" aria-label="Kategori" style="display: flex; flex-wrap: wrap; gap: 8px">
              <button
                v-for="c in CATEGORIES"
                :key="c"
                type="button"
                class="p2-cat"
                :disabled="locked"
                :aria-pressed="category === c"
                @click="category = c"
              >
                {{ c }}
              </button>
            </div>
          </div>
        </section>

        <section class="p2-card p2-card--pad">
          <h2 class="p2-h2">Pris och lager</h2>
          <div class="p2-price-grid">
            <div class="p2-field">
              <label class="p2-label" for="inkop">Inköpspris (ex moms)</label>
              <input id="inkop" v-model="purchase" :disabled="locked" type="number" min="0" class="p2-input p2-input--mono">
            </div>
            <div class="p2-field">
              <span class="p2-label">Pris i butiken</span>
              <span class="p2-mono" style="font-size: 26px; font-weight: 500; min-height: 48px; display: flex; align-items: center; color: var(--p2-accent)">{{ fmt(price) }} kr</span>
            </div>
            <div class="p2-field">
              <label class="p2-label" for="lager">Antal i lager</label>
              <input id="lager" v-model="stock" :disabled="locked" type="number" min="0" class="p2-input p2-input--mono">
            </div>
          </div>
          <label style="display: flex; gap: 12px; align-items: flex-start; cursor: pointer">
            <input v-model="storeOnly" :disabled="locked" type="checkbox" style="width: 20px; height: 20px; margin-top: 2px; accent-color: var(--p2-accent)">
            <span style="display: flex; flex-direction: column; gap: 2px">
              <span style="font-weight: 600">Säljs bara i butik</span>
              <span class="p2-note">Syns i webshopen med pris men går inte att köpa online.</span>
            </span>
          </label>
          <span class="p2-mono p2-note">{{ fmt(purchaseNum) }} kr + 45 % påslag + 25 % moms = {{ fmt(price) }} kr</span>
          <div style="display: flex; flex-direction: column; gap: 8px; padding: 14px 16px; background: var(--p2-side); border-radius: 12px">
            <span class="p2-label">Andra butiker</span>
            <!-- TODO: price comparison against other stores. -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; font-size: 14px">
              <span>Alphaspel <span class="p2-mono">[pris]</span></span>
              <span>Speltrollet <span class="p2-mono">[pris]</span></span>
              <span>Dragon's Lair <span class="p2-mono">[pris]</span></span>
              <span>Spelexperten <span class="p2-mono">[pris]</span></span>
            </div>
            <span class="p2-note">Varning om ditt pris ligger klart över marknaden – aldrig förslag om att underprisa.</span>
          </div>
        </section>

        <section class="p2-card p2-card--pad" style="gap: 12px">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap">
            <label class="p2-h2" for="beskr">Beskrivning</label>
            <!-- TODO: draft the Swedish text with Claude (see /api/products/generate-description). -->
            <button type="button" class="p2-btn p2-btn--sm p2-btn--outline" disabled title="Kommer senare">Skriv med Claude</button>
          </div>
          <textarea id="beskr" v-model="description" :disabled="locked" rows="6" placeholder="Svensk produkttext. Engelsk text skapas automatiskt till Shopify." class="p2-input" style="font-size: 15px" />
        </section>
      </div>

      <aside class="p2-stack" style="flex: 2 1 300px">
        <section class="p2-card p2-card--pad" style="gap: 12px">
          <h2 class="p2-h2">Bilder</h2>
          <button
            type="button"
            class="p2-drop"
            :disabled="locked"
            :class="{ 'is-over': dragging }"
            @click="fileInput?.click()"
            @dragover.prevent="dragging = true"
            @dragleave="dragging = false"
            @drop.prevent="onDrop"
          >
            Släpp bilder här eller klicka för att välja
          </button>
          <input ref="fileInput" type="file" accept="image/*" multiple hidden @change="onPick">
          <div style="display: flex; gap: 8px">
            <input v-model="imageLink" type="url" placeholder="…eller klistra in en länk" aria-label="Bildlänk" class="p2-input" style="min-height: 44px; font-size: 14px" @keydown.enter.prevent="addLink">
            <button type="button" class="p2-btn p2-btn--sm" @click="addLink">Lägg till</button>
          </div>
          <div v-if="images.length" class="p2-thumbs">
            <div v-for="(img, i) in images" :key="img.url" class="p2-thumb">
              <img :src="img.url" :alt="img.name">
              <button type="button" aria-label="Ta bort bild" @click="removeImage(i)">×</button>
            </div>
          </div>
        </section>

        <section class="p2-card p2-card--pad" style="gap: 12px">
          <h2 class="p2-h2">Innan publicering</h2>
          <div v-for="k in checks" :key="k.label" style="display: flex; gap: 12px; align-items: flex-start">
            <span class="p2-check" :class="k.ok ? 'is-ok' : 'is-todo'" aria-hidden="true">{{ k.ok ? '✓' : '!' }}</span>
            <div style="display: flex; flex-direction: column; gap: 2px">
              <span style="font-weight: 500">{{ k.label }}</span>
              <span class="p2-note">{{ k.sub }}</span>
            </div>
          </div>
        </section>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.p2-newprod { display: flex; flex-direction: column; gap: 24px; }
.p2-cat {
  font: inherit; font-size: 14px; font-weight: 500; min-height: 44px; padding: 0 16px; border-radius: 999px;
  border: 1px solid var(--p2-input); background: #fff; color: var(--p2-text); cursor: pointer;
}
.p2-cat[aria-pressed='true'] { background: var(--p2-text); color: #fff; border-color: var(--p2-text); }
.p2-price-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
@media (max-width: 560px) { .p2-price-grid { grid-template-columns: 1fr; } }
.p2-drop {
  font: inherit; min-height: 160px; border: 1.5px dashed var(--p2-input); border-radius: 12px;
  background: var(--p2-side); color: var(--p2-mute); font-size: 15px; cursor: pointer;
}
.p2-drop.is-over { border-color: var(--p2-accent); color: var(--p2-accent); }
.p2-thumbs { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; }
.p2-thumb { position: relative; aspect-ratio: 1; border-radius: 10px; overflow: hidden; border: 1px solid var(--p2-line); }
.p2-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.p2-thumb button { position: absolute; top: 4px; right: 4px; width: 28px; height: 28px; border-radius: 50%; border: 0; background: rgba(26, 26, 26, 0.7); color: #fff; cursor: pointer; line-height: 1; }
.p2-check { flex: none; width: 22px; height: 22px; border-radius: 50%; color: #fff; font-size: 13px; display: flex; align-items: center; justify-content: center; margin-top: 1px; }
.p2-check.is-ok { background: var(--p2-ok); }
.p2-check.is-todo { background: var(--p2-warn); }
</style>
