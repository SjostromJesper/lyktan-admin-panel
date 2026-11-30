<script setup lang="ts">
// Portal 2.0 — make and print one TCG single label (38.1 × 25.4 mm, Zebra ZD220). Everything happens in the
// browser: the ZPL comes from utils/labelZpl, the preview from Labelary and printing from Zebra Browser Print.
import { CARD_GAMES } from '#shared/utils/cardGames'
import { normalizeEan, randomEan } from '#shared/utils/ean'

definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Etiketter' })

const URL_KEY = 'p2-browserprint-url'
const LABELARY = 'https://api.labelary.com/v1/printers/8dpmm/labels/1.5x1/0/'

const TAG_COLORS = ['Orange', 'Blå', 'Grön', 'Lila', 'Gul']
const GAME_KEY = 'p2-label-game'
const COLOR_KEY = 'p2-label-color'

const form = reactive({ game: '', name: '', set: '', color: '', code: '', price: '', ean: '', copies: 1 as number | string })
// The sort tag on the label is the color and the code, e.g. "Orange 3-044".
const tag = computed(() => [form.color, form.code.trim()].filter(Boolean).join(' '))
const printerUrl = ref(BROWSER_PRINT_URL)
const status = ref<{ ok: boolean, text: string } | null>(null)
const busy = ref(false)
// A new barcode is being fetched.
const drawing = ref(false)

const label = computed(() => {
  try {
    return { zpl: labelZpl({ ean: form.ean, name: form.name, set: form.set, tag: tag.value, price: form.price, copies: Number(form.copies) }), error: '' }
  } catch (err: any) {
    return { zpl: '', error: String(err?.message ?? err) }
  }
})
const copies = computed(() => clampCopies(form.copies))
const missing = computed(() => [!form.name.trim() && 'kortnamn', !form.price.trim() && 'pris', !form.ean.trim() && 'streckkod'].filter(Boolean).join(', '))
const priceInvalid = computed(() => !!form.price.trim() && !/^\d[\d ]*([,.]\d{1,2})?$/.test(form.price.trim()))
const ready = computed(() => !!label.value.zpl && !missing.value && !priceInvalid.value && !drawing.value)
// Tells the user when a long text has been cut to fit.
const shortened = computed(() => label.value.zpl.includes(escapeZplField('…')) && ![form.name, form.set, tag.value].some((v) => v.includes('…')))

// ---- Preview (debounced; the page works without it) ----
const preview = ref('')
const previewState = ref<'loading' | 'ok' | 'failed'>('loading')
let timer: ReturnType<typeof setTimeout> | undefined
let request: AbortController | undefined

const setPreview = (url: string) => {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = url
}

const renderPreview = async (zpl: string) => {
  request?.abort()
  const current = new AbortController()
  request = current
  try {
    // Sent as a file so that characters like & and % reach Labelary unchanged.
    const body = new FormData()
    body.append('file', new Blob([zpl.replace(/\^PQ\d+/, '^PQ1')]), 'label.zpl')
    const res = await fetch(LABELARY, { method: 'POST', headers: { Accept: 'image/png' }, body, signal: current.signal })
    if (!res.ok) throw new Error(String(res.status))
    const blob = await res.blob()
    if (current !== request) return
    setPreview(URL.createObjectURL(blob))
    previewState.value = 'ok'
  } catch {
    if (current !== request) return
    setPreview('')
    previewState.value = 'failed'
  }
}

const schedulePreview = () => {
  clearTimeout(timer)
  const zpl = label.value.zpl
  if (!zpl) {
    request?.abort()
    request = undefined
    setPreview('')
    previewState.value = 'failed'
    return
  }
  previewState.value = 'loading'
  timer = setTimeout(() => renderPreview(zpl), 400)
}

onMounted(() => {
  try {
    printerUrl.value = localStorage.getItem(URL_KEY) || BROWSER_PRINT_URL
    form.game = localStorage.getItem(GAME_KEY) ?? ''
    form.color = localStorage.getItem(COLOR_KEY) ?? ''
  } catch { /* private window: keep the default */ }
  newCode()
  // The copy count doesn't change the picture, so it doesn't trigger a new preview.
  watch(() => label.value.zpl.replace(/\^PQ\d+/, ''), schedulePreview, { immediate: true })
})

onBeforeUnmount(() => {
  clearTimeout(timer)
  request?.abort()
  request = undefined
  setPreview('')
})

// The barcode is left out: it changes by itself after printing, and the "Utskriven" message should stay.
watch(() => [form.game, form.name, form.set, form.color, form.code, form.price, form.copies], () => { status.value = null })

watch(printerUrl, (url) => {
  try {
    localStorage.setItem(URL_KEY, url)
  } catch { /* not remembered, that's all */ }
})

// Game and color usually stay the same for a whole pile of cards.
watch(() => [form.game, form.color], ([game, color]) => {
  try {
    localStorage.setItem(GAME_KEY, game!)
    localStorage.setItem(COLOR_KEY, color!)
  } catch { /* not remembered */ }
})

// Every print gets its own barcode: one is filled in from the start, and a new one after each print or save.
const newCode = async () => {
  drawing.value = true
  try {
    // The server picks a code no card has had; without it (e.g. before the migration) any random code will do.
    form.ean = (await $fetch<{ code: string }>('/api/portal2/labels/code')).code
  } catch {
    form.ean = randomEan()
  } finally {
    drawing.value = false
  }
}
// Seven typed digits get their check digit filled in.
const completeEan = () => {
  const full = normalizeEan(form.ean)
  if (full) form.ean = full
}

// What was printed (or saved) last — this is what can be put up in the webshop, or printed again.
const labelled = ref<{ name: string, set: string, price: string, tag: string, ean: string, copies: number, zpl: string } | null>(null)
const snapshot = () => ({ name: form.name.trim(), set: form.set.trim(), price: form.price.trim(), tag: tag.value, ean: normalizeEan(form.ean) ?? '', copies: copies.value, zpl: label.value.zpl })

const nextCard = () => {
  Object.assign(form, { name: '', set: '', code: '', price: '', ean: '', copies: 1 })
  labelled.value = null
  newCode()
  document.getElementById('l-name')?.focus()
}

const save = () => {
  const printed = snapshot()
  const base = printed.name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, '-').slice(0, 60) || 'etikett'
  const url = URL.createObjectURL(new Blob([printed.zpl], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${base}.zpl`
  a.click()
  URL.revokeObjectURL(url)
  labelled.value = printed
  newCode()
}

const send = async (printed: NonNullable<typeof labelled.value>) => {
  busy.value = true
  status.value = null
  try {
    const { printer } = await browserPrint(printed.zpl, printerUrl.value)
    status.value = { ok: true, text: `Utskriven (${printed.copies} st på ${printer}) med streckkod ${printed.ean}` }
    return true
  } catch (err: any) {
    status.value = { ok: false, text: String(err?.message ?? err) }
    return false
  } finally {
    busy.value = false
  }
}

const print = async () => {
  if (!ready.value || busy.value) return
  // Taken before printing, so that typing during the print doesn't change what was recorded.
  const printed = snapshot()
  if (!await send(printed)) return
  labelled.value = printed
  await newCode()
}

// For a label that came out badly: the same label again, with the same barcode.
const reprint = () => {
  if (labelled.value && !busy.value) send(labelled.value)
}
</script>

<template>
  <div class="p2-stack">
    <header class="p2-head">
      <div class="p2-head-text">
        <span class="p2-eyebrow">Singlar</span>
        <h1 class="p2-h1">Etiketter</h1>
        <span class="p2-note">Vikbar etikett 38,1 × 25,4 mm till toploader · Zebra ZD220</span>
      </div>
    </header>

    <div class="p2-split">
      <form class="p2-card p2-card--pad" style="flex: 1 1 340px" @submit.prevent="print">
        <div class="p2-field">
          <label class="p2-label" for="l-game">Kortspel</label>
          <select id="l-game" v-model="form.game" class="p2-input">
            <option value="" disabled>Välj kortspel…</option>
            <option v-for="g in CARD_GAMES" :key="g.id" :value="g.id">{{ g.label }}</option>
          </select>
        </div>
        <div class="p2-field">
          <label class="p2-label" for="l-name">Kortnamn</label>
          <input id="l-name" v-model="form.name" class="p2-input" type="text" :maxlength="LABEL_LIMITS.name" autocomplete="off">
        </div>
        <div class="p2-field">
          <label class="p2-label" for="l-set">Set och nummer</label>
          <input id="l-set" v-model="form.set" class="p2-input" type="text" :maxlength="LABEL_LIMITS.set" autocomplete="off">
        </div>
        <fieldset class="l-tag">
          <legend class="p2-label">Sorteringstagg</legend>
          <select v-model="form.color" class="p2-input" style="flex: 1 1 90px; width: auto; min-width: 0" aria-label="Färg">
            <option value="">Ingen färg</option>
            <option v-for="c in TAG_COLORS" :key="c" :value="c">{{ c }}</option>
          </select>
          <input v-model="form.code" class="p2-input p2-input--mono" style="flex: 1 1 90px; width: auto; min-width: 0" type="text" maxlength="9" placeholder="3-044" aria-label="Kod" autocomplete="off">
        </fieldset>
        <div class="l-row">
          <div class="p2-field" style="flex: 1 1 140px">
            <label class="p2-label" for="l-price">Pris (kr)</label>
            <input id="l-price" v-model="form.price" class="p2-input p2-input--mono" type="text" inputmode="decimal" :maxlength="LABEL_LIMITS.price" autocomplete="off">
          </div>
          <div class="p2-field" style="flex: 0 1 110px">
            <label class="p2-label" for="l-copies">Antal</label>
            <input id="l-copies" v-model="form.copies" class="p2-input p2-input--mono" type="number" min="1" max="99" step="1" @blur="form.copies = copies">
          </div>
        </div>
        <div class="p2-field">
          <label class="p2-label" for="l-ean">Streckkod (EAN-8)</label>
          <div class="l-row" style="flex-wrap: nowrap">
            <input id="l-ean" v-model="form.ean" class="p2-input p2-input--mono" type="text" inputmode="numeric" :maxlength="LABEL_LIMITS.ean" placeholder="Slumpas automatiskt" autocomplete="off" @blur="completeEan">
            <button type="button" class="p2-btn" :disabled="drawing" @click="newCode">Slumpa</button>
          </div>
          <span class="p2-note">En ny kod fylls i efter varje utskrift. Antal i samma utskrift får samma kod.</span>
        </div>

        <p v-if="priceInvalid" class="p2-banner p2-banner--error" role="alert">Priset ska vara en siffra, t.ex. 25 eller 25,50.</p>
        <p v-if="label.error" class="p2-banner p2-banner--error" role="alert">{{ label.error }}</p>
        <p v-if="shortened" class="p2-note">En text är för lång för etiketten och har kortats med … (se förhandsvisningen).</p>
      </form>

      <div class="p2-stack" style="flex: 1 1 340px">
        <section class="p2-card p2-card--pad" aria-label="Förhandsvisning">
          <h2 class="p2-h2">Förhandsvisning</h2>
          <div class="l-paper">
            <img v-if="preview" :src="preview" alt="Förhandsvisning av etiketten" :class="{ 'is-stale': previewState === 'loading' }">
            <span v-else class="p2-note">{{ previewState === 'loading' ? 'Hämtar förhandsvisning…' : label.error ? 'Rätta felet för att se etiketten.' : 'Förhandsvisningen kunde inte hämtas. Det går ändå att spara och skriva ut.' }}</span>
          </div>
          <span class="p2-note">Vänster halva (streckkoden) hamnar på baksidan, höger halva på framsidan.</span>

          <div class="l-row">
            <button type="button" class="p2-btn p2-btn--primary" style="flex: 1 1 160px" :disabled="!ready || busy" @click="print">{{ busy ? 'Skriver ut…' : `Skriv ut ${copies} st` }}</button>
            <button type="button" class="p2-btn" style="flex: 0 1 140px" :disabled="!ready" @click="save">Spara .zpl</button>
          </div>
          <p v-if="missing" class="p2-note">Fyll i {{ missing }} för att skriva ut.</p>
          <p v-if="status" class="p2-banner" :class="status.ok ? 'l-ok' : 'p2-banner--error'" :role="status.ok ? 'status' : 'alert'">{{ status.text }}</p>
          <button v-if="labelled" type="button" class="p2-btn p2-btn--sm" :disabled="busy" @click="reprint">Skriv ut senaste igen ({{ labelled.copies }} st, kod {{ labelled.ean }})</button>
        </section>

        <P2LabelPublish
          v-if="labelled"
          :key="`${labelled.ean}|${labelled.name}|${labelled.set}`"
          :game="form.game"
          :name="labelled.name"
          :set-text="labelled.set"
          :price="labelled.price"
          :copies="labelled.copies"
          :label-code="labelled.ean"
          :sort-tag="labelled.tag"
          @next="nextCard"
        />

        <details class="p2-card l-details">
          <summary>Skrivaradress</summary>
          <div class="p2-field">
            <label class="p2-label" for="l-url">Zebra Browser Print</label>
            <input id="l-url" v-model.trim="printerUrl" class="p2-input p2-input--mono" type="url" spellcheck="false">
            <div class="l-row">
              <button type="button" class="p2-btn p2-btn--sm" @click="printerUrl = 'http://127.0.0.1:9100'">http · 9100</button>
              <button type="button" class="p2-btn p2-btn--sm" @click="printerUrl = 'https://127.0.0.1:9101'">https · 9101</button>
            </div>
            <span class="p2-note">Sparas i den här webbläsaren. Välj https om utskriften blockeras när portalen körs över https.</span>
          </div>
        </details>

        <details class="p2-card l-details">
          <summary>Visa ZPL-kod</summary>
          <pre class="p2-mono">{{ label.zpl || '–' }}</pre>
        </details>
      </div>
    </div>
  </div>
</template>

<style scoped>
.l-row { display: flex; flex-wrap: wrap; gap: 10px; }
.l-tag { display: flex; flex-wrap: wrap; gap: 10px; border: 0; margin: 0; padding: 0; min-width: 0; }
.l-tag legend { margin-bottom: 6px; padding: 0; }
.l-paper {
  aspect-ratio: 305 / 203; width: 100%; max-width: 460px; align-self: center; display: grid; place-items: center;
  background: #fff; border: 1px solid var(--p2-input); border-radius: 10px; overflow: hidden; text-align: center; padding: 0;
}
.l-paper img { width: 100%; height: 100%; image-rendering: pixelated; }
.l-paper img.is-stale { opacity: 0.5; }
.l-paper span { padding: 16px; }
.l-ok { background: var(--p2-ok-bg); border-color: var(--p2-ok-line); color: var(--p2-ok); font-weight: 600; }
.l-details { padding: 0 20px; }
.l-details summary { cursor: pointer; min-height: 48px; display: flex; align-items: center; font-weight: 600; }
.l-details > div, .l-details pre { margin: 0 0 18px; }
.l-details pre { font-size: 12px; line-height: 1.6; overflow-x: auto; white-space: pre; }
</style>
