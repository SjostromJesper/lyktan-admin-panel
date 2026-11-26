<script setup lang="ts">
// Portal 2.0 → Etiketter: puts the card that was just labelled up in the webshop's singles section.
import { CARD_GAME_LABELS } from '#shared/utils/cardGames'

const props = defineProps<{
  /** Chosen in the label form (id from shared/utils/cardGames). */
  game: string
  name: string
  /** "Set och nummer" as written on the label, e.g. "OP-09 044/119". */
  setText: string
  price: string
  copies: number
  labelCode: string
  sortTag: string
}>()
defineEmits<{ next: [] }>()

const CONDITIONS = [{ value: 'NM', label: 'NM – Nyskick' }, { value: 'EX', label: 'EX – Utmärkt' }, { value: 'GD', label: 'GD – Bra' }, { value: 'LP', label: 'LP – Ok' }, { value: 'PL', label: 'PL – Dåligt' }, { value: 'PO', label: 'PO – Dåligt' }]
const LANGUAGES = [{ value: 'en', label: 'Engelska' }, { value: 'ja', label: 'Japanska' }, { value: 'sv', label: 'Svenska' }, { value: 'de', label: 'Tyska' }, { value: 'fr', label: 'Franska' }, { value: 'it', label: 'Italienska' }, { value: 'es', label: 'Spanska' }, { value: 'pt', label: 'Portugisiska' }, { value: 'ko', label: 'Koreanska' }, { value: 'zhs', label: 'Kinesiska (förenklad)' }, { value: 'zht', label: 'Kinesiska (traditionell)' }]

const { canEditScan } = usePermissions()

// "OP-09 044/119" → set code "OP-09", number "044". Both can be corrected by hand.
const split = (value: string) => {
  const parts = value.trim().split(/\s+/).filter(Boolean)
  const last = parts.at(-1) ?? ''
  if (parts.length > 1 && /\d/.test(last)) return { code: parts.slice(0, -1).join(' '), number: last.replace(/^#/, '').split('/')[0] ?? '' }
  return { code: parts.join(' '), number: '' }
}

const card = reactive({ setCode: '', number: '', setName: '', rarity: '', condition: 'NM', language: 'en', foil: false, quantity: 1 as number | string })
watch(() => props.setText, (value) => {
  const { code, number } = split(value)
  card.setCode = code
  card.number = number
}, { immediate: true })
watch(() => props.copies, (value) => { card.quantity = value }, { immediate: true })

// ---- Photo: scaled down in the browser before it is sent ----
const image = ref('')
const imageError = ref('')

const pickImage = async (event: Event) => {
  const file = (event.target as HTMLInputElement).files?.[0]
  image.value = ''
  imageError.value = ''
  if (!file) return
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const context = canvas.getContext('2d')!
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    image.value = canvas.toDataURL('image/jpeg', 0.85)
  } catch {
    imageError.value = 'Bilden kunde inte läsas. Använd en JPG- eller PNG-bild.'
  }
}

// ---- Publish ----
const priceSek = computed(() => {
  const value = Number(props.price.replace(/\s/g, '').replace(',', '.'))
  return Number.isInteger(value) && value > 0 ? value : null
})
const quantity = computed(() => clampCopies(card.quantity))
const missing = computed(() => [
  !props.name.trim() && 'kortnamn',
  !props.game && 'kortspel (väljs högst upp i formuläret)',
  !card.number.trim() && 'kortnummer',
  !image.value && 'bild'
].filter(Boolean).join(', '))

// The copies created for this card; kept so that a retry continues instead of creating them again.
const created = ref<{ batchId: string, ids: string[] } | null>(null)
const published = ref(0)
const handle = ref('')
const warning = ref('')
const errorText = ref('')
const busy = ref(false)
const done = computed(() => !!created.value && published.value === created.value.ids.length)

const publish = async () => {
  if (busy.value || done.value || (!created.value && (missing.value || !priceSek.value))) return
  busy.value = true
  errorText.value = ''
  try {
    if (!created.value) {
      created.value = await $fetch<{ batchId: string, ids: string[] }>('/api/portal2/labels/stock', {
        method: 'POST',
        body: { ...card, game: props.game, quantity: quantity.value, name: props.name, priceSek: priceSek.value, sortTag: props.sortTag, labelCode: props.labelCode, image: image.value }
      })
    }
    const { batchId, ids } = created.value
    while (published.value < ids.length) {
      const result = await $fetch<{ handle: string, warning: string | null }>(`/api/scan/batches/${batchId}/publish`, { method: 'POST', body: { id: ids[published.value] } })
      handle.value = result.handle
      warning.value = result.warning ?? warning.value
      published.value++
    }
  } catch (err: any) {
    errorText.value = err?.data?.statusMessage || 'Det gick inte att lägga upp kortet'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="p2-card p2-card--pad" aria-label="Lägg upp i webbshoppen">
    <h2 class="p2-h2">Lägg upp i webbshoppen</h2>
    <p class="p2-note">Kortet syns direkt bland singelkorten<template v-if="game"> för {{ CARD_GAME_LABELS[game] }}</template>, med namnet och priset från etiketten<template v-if="priceSek"> ({{ priceSek.toLocaleString('sv-SE') }} kr)</template>.</p>

    <fieldset class="l-fields" :disabled="busy || !!created || !canEditScan">
      <div class="l-grid">
        <label class="p2-field"><span class="p2-label">Skick</span>
          <select v-model="card.condition" class="p2-input">
            <option v-for="c in CONDITIONS" :key="c.value" :value="c.value">{{ c.label }}</option>
          </select>
        </label>
        <label class="p2-field"><span class="p2-label">Setkod</span>
          <input v-model="card.setCode" class="p2-input p2-input--mono" type="text" maxlength="20">
        </label>
        <label class="p2-field"><span class="p2-label">Kortnummer</span>
          <input v-model="card.number" class="p2-input p2-input--mono" type="text" maxlength="20">
        </label>
        <label class="p2-field"><span class="p2-label">Setnamn (valfritt)</span>
          <input v-model="card.setName" class="p2-input" type="text" maxlength="120">
        </label>
        <label class="p2-field"><span class="p2-label">Rarity (valfritt)</span>
          <input v-model="card.rarity" class="p2-input" type="text" maxlength="40">
        </label>
        <label class="p2-field"><span class="p2-label">Språk</span>
          <select v-model="card.language" class="p2-input">
            <option v-for="l in LANGUAGES" :key="l.value" :value="l.value">{{ l.label }}</option>
          </select>
        </label>
        <label class="p2-field"><span class="p2-label">Antal i lager</span>
          <input v-model="card.quantity" class="p2-input p2-input--mono" type="number" min="1" max="99" @blur="card.quantity = quantity">
        </label>
      </div>
      <label class="l-check"><input v-model="card.foil" type="checkbox"> Foil</label>
      <label class="p2-field"><span class="p2-label">Foto på kortet</span>
        <input class="p2-input l-file" type="file" accept="image/*" @change="pickImage">
      </label>
      <img v-if="image" :src="image" alt="Valt foto" class="l-photo">
    </fieldset>

    <p v-if="imageError" class="p2-banner p2-banner--error" role="alert">{{ imageError }}</p>
    <p v-if="price.trim() && !priceSek" class="p2-banner p2-banner--error" role="alert">Priset i webbshoppen måste vara hela kronor.</p>
    <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}<template v-if="created"> ({{ published }} av {{ created.ids.length }} upplagda)</template></p>

    <template v-if="done">
      <p class="p2-banner l-ok" role="status">Upplagt: {{ published }} st i webbshoppen. Det kan dröja någon minut innan det syns.</p>
      <p v-if="warning" class="p2-banner p2-banner--error" role="alert">{{ warning }}</p>
      <div class="l-row">
        <a class="p2-btn" :href="`https://butiklyktan.se/singelkort/${handle}`" target="_blank" rel="noopener">Visa i webbshoppen</a>
        <button type="button" class="p2-btn p2-btn--primary" @click="$emit('next')">Nästa kort</button>
      </div>
    </template>
    <template v-else>
      <button type="button" class="p2-btn p2-btn--primary" :disabled="busy || !canEditScan || (!created && (!!missing || !priceSek))" @click="publish">
        {{ busy ? `Lägger upp… ${published}/${created?.ids.length ?? quantity}` : created ? 'Försök igen' : `Lägg upp ${quantity} st i webbshoppen` }}
      </button>
      <p v-if="missing && !created" class="p2-note">Fyll i {{ missing }}.</p>
    </template>
  </section>
</template>

<style scoped>
.l-fields { border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.l-fields:disabled { opacity: 0.7; }
.l-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
.l-check { display: flex; align-items: center; gap: 10px; min-height: 44px; font-weight: 600; font-size: 14px; }
.l-check input { width: 20px; height: 20px; accent-color: var(--p2-accent); }
.l-file { padding: 11px 14px; font-size: 14px; }
.l-photo { max-height: 220px; max-width: 100%; align-self: flex-start; border-radius: 10px; border: 1px solid var(--p2-line); }
.l-row { display: flex; flex-wrap: wrap; gap: 10px; }
.l-ok { background: var(--p2-ok-bg); border-color: var(--p2-ok-line); color: var(--p2-ok); font-weight: 600; }
</style>
