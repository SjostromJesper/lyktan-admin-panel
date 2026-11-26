<script setup lang="ts">
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Skanna in batch' })

const repo = useSinglesRepo()
const route = useRoute()
const { canEditScan } = usePermissions()

const batches = ref<BatchSummary[]>([])
const batch = ref<SinglesBatch | null>(null)
const loading = ref(true)
const errorText = ref('')
const notice = ref('')
const busy = ref(false)
const progress = ref('')

const shelves = Object.keys(SHELF_COLORS) as Shelf[]
const shelfColor = computed(() => (batch.value?.shelf_color ? SHELF_COLORS[batch.value.shelf_color] : '#9a958d'))
const shelfName = computed(() => batch.value?.shelf_color ?? 'Ingen hylla')
const batchCode = computed(() =>
  batch.value ? `${batch.value.shelf_plan ?? '?'}-${batch.value.batch_no == null ? '???' : String(batch.value.batch_no).padStart(3, '0')}` : ''
)

const fail = (err: any, fallback: string) => {
  errorText.value = err?.data?.statusMessage || fallback
}

const open = async (summary: BatchSummary) => {
  loading.value = true
  errorText.value = ''
  try {
    batch.value = await repo.loadBatch(summary)
  } catch (err) {
    fail(err, 'Kunde inte hämta bunten')
  } finally {
    loading.value = false
  }
}

const refreshBatch = async () => {
  if (!batch.value) return
  const fresh = (await repo.listBatches()).find((b) => b.id === batch.value!.id)
  if (fresh) {
    batches.value = batches.value.map((b) => (b.id === fresh.id ? fresh : b))
    await open(fresh)
  }
}

onMounted(async () => {
  try {
    batches.value = await repo.listBatches()
    const wanted = typeof route.query.batch === 'string' ? route.query.batch : null
    const pick = batches.value.find((b) => b.id === wanted) ?? batches.value[0]
    if (pick) await open(pick)
    else loading.value = false
  } catch (err) {
    fail(err, 'Kunde inte hämta buntar')
    loading.value = false
  }
})

const rows = computed(() => batch.value?.rows ?? [])
const needsCheck = (r: SingleRow) => !r.sure
const unsure = computed(() => rows.value.filter(needsCheck).length)
const ready = computed(() => rows.value.filter((r) => !needsCheck(r)))
const toPublish = computed(() => ready.value.filter((r) => !r.published && (r.channel === 'Shopify' || r.channel === 'Båda')))
const value = computed(() => ready.value.reduce((sum, r) => sum + (r.priceSek ?? 0), 0))
const kr = (n: number) => `${n.toLocaleString('sv-SE')} kr`

const guard = async (fn: () => Promise<void>, fallback: string) => {
  busy.value = true
  errorText.value = ''
  notice.value = ''
  try {
    await fn()
  } catch (err) {
    fail(err, fallback)
  } finally {
    busy.value = false
  }
}

const setShelf = (patch: { shelf_color?: Shelf | null, shelf_plan?: number | null }) =>
  guard(async () => {
    await repo.setShelf(batch.value!.id, patch)
    await refreshBatch()
  }, 'Kunde inte spara hyllan')

// Picking a channel on a card also confirms it — the person has looked at it.
const setChannel = (row: SingleRow, channel: Channel) =>
  guard(async () => {
    await repo.setChannel(row.id, channel)
    if (!row.confirmed && row.hasCard) await repo.confirm(batch.value!.id, [row.id])
    await open(batch.value!)
  }, 'Kunde inte ändra kanal')

const setAll = (channel: Channel) =>
  guard(async () => {
    await repo.setChannelAll(batch.value!.id, rows.value.filter((r) => !r.published).map((r) => r.id), channel)
    await open(batch.value!)
  }, 'Kunde inte ändra kanal')

const confirmRow = (row: SingleRow) =>
  guard(async () => {
    await repo.confirm(batch.value!.id, [row.id])
    await open(batch.value!)
  }, 'Kunde inte bekräfta kortet')

const publish = () =>
  guard(async () => {
    const targets = toPublish.value
    // Publishing needs a "confirmed" card; the "Säker" ones are confirmed on the way.
    const unconfirmed = targets.filter((r) => !r.confirmed).map((r) => r.id)
    if (unconfirmed.length) await repo.confirm(batch.value!.id, unconfirmed)

    let done = 0
    const failed: string[] = []
    for (const row of targets) {
      progress.value = `Publicerar ${done + 1} av ${targets.length}…`
      try {
        await repo.publishOne(batch.value!.id, row.id)
      } catch (err: any) {
        failed.push(`${row.name}: ${err?.data?.statusMessage || 'misslyckades'}`)
      }
      done++
    }
    progress.value = ''
    await open(batch.value!)
    notice.value = failed.length
      ? `${targets.length - failed.length} av ${targets.length} publicerade. ${failed.join(' · ')}`
      : `${targets.length} kort publicerade i Shopify med taggen single.`
  }, 'Publiceringen avbröts')

const printLabels = () =>
  guard(async () => {
    if (batch.value?.shelf_plan == null) {
      errorText.value = 'Välj hyllplan först – det ingår i etikettkoden.'
      return
    }
    const labels = ready.value.map((r) => ({ code: r.label, name: r.name, info: [r.game, r.condition].filter(Boolean).join(' · ') }))
    const result = await printZpl(zplLabels(labels), `etiketter-${batchCode.value}.zpl`, 'Singlar')
    notice.value = result === 'printed'
      ? `${labels.length} etiketter skickades till skrivaren.`
      : `Hittade ingen Zebra-skrivare via Browser Print – ${labels.length} etiketter laddades ner som ZPL-fil.`
  }, 'Kunde inte skapa etiketter')

const stepNow = computed(() => (!rows.value.length ? 1 : toPublish.value.length || unsure.value ? 2 : 3))
</script>

<template>
  <div class="p2-singles">
    <header class="p2-head">
      <div class="p2-head-text">
        <span class="p2-eyebrow">Singlar</span>
        <h1 class="p2-h1">Skanna in batch</h1>
      </div>
      <ol class="p2-steps">
        <li :class="stepNow > 1 ? 'is-done' : 'is-now'">1 Ladda upp{{ stepNow > 1 ? ' ✓' : '' }}</li>
        <li :class="stepNow > 2 ? 'is-done' : stepNow === 2 ? 'is-now' : ''">2 Granska{{ stepNow > 2 ? ' ✓' : '' }}</li>
        <li :class="{ 'is-now': stepNow === 3 }">3 Publicera &amp; etiketter</li>
      </ol>
    </header>

    <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}</p>
    <p v-if="notice" class="p2-banner" role="status">{{ notice }}</p>

    <div v-if="batches.length" style="display: flex; flex-wrap: wrap; gap: 12px; align-items: center">
      <label for="batch" class="p2-label">Bunt</label>
      <select id="batch" class="p2-input" style="width: auto; min-height: 44px; font-size: 14px" :value="batch?.id" @change="open(batches.find((b) => b.id === ($event.target as HTMLSelectElement).value)!)">
        <option v-for="b in batches" :key="b.id" :value="b.id">{{ b.name }} · {{ b.item_count }} kort</option>
      </select>
      <NuxtLink v-if="batch" :to="`/skanning/${batch.id}`" class="p2-note">Rätta igenkänning i skanningsvyn →</NuxtLink>
    </div>
    <p v-else-if="!loading && !errorText" class="p2-banner">Inga buntar än. Skanna in kort under <NuxtLink to="/skanning">Skanning</NuxtLink> så dyker de upp här.</p>

    <template v-if="batch">
      <section style="display: flex; flex-wrap: wrap; gap: 16px; align-items: stretch">
        <div class="p2-card" style="flex: 2 1 360px; display: flex; align-items: center; gap: 16px; padding: 18px 20px">
          <span class="p2-shelf-mark" :style="{ background: shelfColor }" aria-hidden="true">{{ batch.shelf_plan ?? '?' }}</span>
          <div style="flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; min-width: 0">
            <span class="p2-mono" style="font-size: 20px; font-weight: 500">{{ shelfName }} {{ batchCode }}</span>
            <span class="p2-mute" style="font-size: 14px">Hylla {{ shelfName }} · hyllplan {{ batch.shelf_plan ?? '–' }} · batch {{ batch.batch_no == null ? '–' : String(batch.batch_no).padStart(3, '0') }} · {{ batch.name }}</span>
          </div>
          <div style="display: flex; gap: 8px">
            <select class="p2-input" style="width: auto; min-height: 44px; font-size: 14px" aria-label="Hyllfärg" :disabled="!canEditScan || busy" :value="batch.shelf_color ?? ''" @change="setShelf({ shelf_color: (($event.target as HTMLSelectElement).value || null) as Shelf | null })">
              <option value="">Färg…</option>
              <option v-for="s in shelves" :key="s" :value="s">{{ s }}</option>
            </select>
            <select class="p2-input" style="width: auto; min-height: 44px; font-size: 14px" aria-label="Hyllplan" :disabled="!canEditScan || busy" :value="batch.shelf_plan ?? ''" @change="setShelf({ shelf_plan: ($event.target as HTMLSelectElement).value ? Number(($event.target as HTMLSelectElement).value) : null })">
              <option value="">Plan…</option>
              <option v-for="n in 9" :key="n" :value="n">Plan {{ n }}</option>
            </select>
          </div>
        </div>
        <div style="flex: 1 1 220px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px">
          <div class="p2-stat"><span class="p2-note">Kort</span><span class="p2-stat-v">{{ rows.length }}</span></div>
          <div class="p2-stat"><span class="p2-note">Kolla</span><span class="p2-stat-v" style="color: var(--p2-warn)">{{ unsure }}</span></div>
          <div class="p2-stat"><span class="p2-note">Värde</span><span class="p2-stat-v" style="font-size: 20px">{{ kr(value) }}</span></div>
        </div>
      </section>

      <section class="p2-card" aria-label="Kort i batchen">
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 20px; border-bottom: 1px solid var(--p2-line); background: var(--p2-side)">
          <span style="font-size: 14px; color: var(--p2-chip-text)">Sätt kanal för alla:</span>
          <div role="group" aria-label="Kanal för alla" style="display: flex; gap: 6px">
            <button v-for="c in CHANNELS" :key="c" type="button" class="p2-all" :disabled="!canEditScan || busy" @click="setAll(c)">{{ c }}</button>
          </div>
        </div>
        <div class="p2-table-scroll">
          <div style="min-width: 900px">
            <div class="p2-trow p2-thead">
              <span>Bild</span><span>Kort</span><span>Igenkänning</span><span>Skick</span><span>Pris</span><span>Säljs på</span><span>Etikett</span>
            </div>
            <div v-for="r in rows" :key="r.id" class="p2-trow p2-tbody" :style="{ background: needsCheck(r) ? '#fffaf6' : '#ffffff' }">
              <img v-if="r.imageUrl" :src="r.imageUrl" alt="" class="p2-img" loading="lazy">
              <span v-else class="p2-img" aria-hidden="true" />
              <div style="display: flex; flex-direction: column; gap: 2px; min-width: 0">
                <span style="font-weight: 600">{{ r.name }}</span>
                <span class="p2-note" style="font-size: 13px">{{ [r.game, r.set].filter(Boolean).join(' · ') }}</span>
                <span v-if="r.publishError" class="p2-note" style="color: var(--p2-warn)">{{ r.publishError }}</span>
                <button v-if="needsCheck(r) && r.hasCard && canEditScan" type="button" class="p2-all" style="align-self: flex-start" :disabled="busy" @click="confirmRow(r)">Bekräfta kortet</button>
                <NuxtLink v-else-if="needsCheck(r)" :to="`/skanning/${batch.id}`" class="p2-note" style="color: var(--p2-accent)">Välj rätt kort i skanningsvyn →</NuxtLink>
              </div>
              <span class="p2-chip" :class="r.published ? 'p2-chip--ok' : needsCheck(r) ? 'p2-chip--warn' : 'p2-chip--ok'" style="justify-self: start">
                {{ r.published ? 'Publicerad' : r.confirmed ? 'Bekräftad' : r.sure ? 'Säker' : 'Kolla' }}
              </span>
              <span class="p2-mono" style="font-size: 14px">{{ r.condition }}</span>
              <div style="display: flex; flex-direction: column; gap: 2px">
                <span class="p2-mono" style="font-weight: 500">{{ r.priceSek == null ? '–' : kr(r.priceSek) }}</span>
                <span class="p2-note" style="font-size: 12px">Cardmarket trend {{ r.trendEur == null ? '–' : `${r.trendEur.toLocaleString('sv-SE')} €` }}</span>
              </div>
              <div v-if="!r.published" class="p2-seg p2-seg--sm" role="group" aria-label="Kanal" style="justify-self: start">
                <button v-for="c in CHANNELS" :key="c" type="button" :aria-pressed="r.channel === c" :disabled="!canEditScan || busy" @click="setChannel(r, c)">{{ c }}</button>
              </div>
              <span v-else class="p2-note">{{ r.channel }}</span>
              <span class="p2-mono" style="display: inline-flex; align-items: center; gap: 6px; font-size: 14px">
                <span :style="{ background: shelfColor }" style="width: 10px; height: 10px; border-radius: 3px" aria-hidden="true" />{{ r.label }}
              </span>
            </div>
            <p v-if="!rows.length && !loading" class="p2-empty">Bunten har inga kort ännu.</p>
          </div>
        </div>
      </section>

      <div class="p2-actionbar">
        <span style="font-size: 14px; color: var(--p2-chip-text)">
          Alla får taggen <span class="p2-mono">single</span> i Shopify. Kolla-kort publiceras inte förrän du bekräftat dem.
        </span>
        <div style="display: flex; flex-wrap: wrap; gap: 10px">
          <button type="button" class="p2-btn p2-btn--outline" :disabled="busy || !ready.length" @click="printLabels">Skriv ut {{ ready.length }} etiketter (ZD220)</button>
          <button type="button" class="p2-btn p2-btn--primary" style="padding: 0 22px" :disabled="busy || !canEditScan || !toPublish.length" @click="publish">
            {{ progress || (toPublish.length ? `Publicera ${toPublish.length} kort` : 'Inget att publicera') }}
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.p2-singles { display: flex; flex-direction: column; gap: 22px; }
.p2-steps { list-style: none; margin: 0; padding: 0; display: flex; gap: 8px; flex-wrap: wrap; font-size: 14px; }
.p2-steps li { padding: 6px 14px; border-radius: 999px; background: var(--p2-chip); color: var(--p2-chip-text); }
.p2-steps li.is-done { background: var(--p2-ok-bg); color: var(--p2-ok); }
.p2-steps li.is-now { background: var(--p2-text); color: #fff; font-weight: 600; }
.p2-shelf-mark { flex: none; width: 52px; height: 52px; border-radius: 12px; color: #fff; font-family: var(--p2-mono); font-weight: 500; font-size: 15px; display: flex; align-items: center; justify-content: center; }
.p2-stat { padding: 14px 16px; border: 1px solid var(--p2-line); border-radius: 14px; display: flex; flex-direction: column; gap: 2px; }
.p2-stat-v { font-size: 26px; font-weight: 600; }
.p2-all { font: inherit; font-size: 13px; min-height: 36px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--p2-input); background: #fff; cursor: pointer; }
.p2-all:disabled { opacity: 0.55; cursor: not-allowed; }
.p2-trow { display: grid; grid-template-columns: 56px minmax(0, 2.4fr) minmax(0, 1fr) 90px minmax(0, 1.2fr) minmax(0, 1.9fr) 120px; gap: 14px; align-items: center; padding: 10px 20px; }
.p2-thead { font-size: 12px; color: var(--p2-mute); text-transform: uppercase; letter-spacing: 0.06em; border-bottom: 1px solid var(--p2-line); }
.p2-tbody { border-bottom: 1px solid var(--p2-line-soft); }
.p2-img { width: 44px; height: 62px; border-radius: 4px; background: #e9e6e0; border: 1px solid var(--p2-input); display: block; object-fit: cover; }
.p2-actionbar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 14px; padding: 16px 20px; border-radius: 16px; background: var(--p2-side); border: 1px solid var(--p2-line); }
</style>
