<script setup lang="ts">
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Kortinköp' })

const repo = useBuylistRepo()
const { canEditKortinkop } = usePermissions()

const cfg = ref<OfferSettings>({ defaultPct: 60, creditBonusPct: 10, feeKr: 50 })
const open = ref<OfferListItem[]>([])
const valuation = ref<Valuation | null>(null)
const pct = ref(50)
const pay = ref<'cash' | 'credit'>('cash')
const accepted = ref<{ batchId: string, batchNo: number | null } | null>(null)
const busy = ref(false)
const saving = ref(false)
const errorText = ref('')
const search = ref('')
const hits = ref<CardHit[]>([])
const factors = ref<Record<string, number>>({})

const CONDITIONS = ['NM', 'EX', 'GD', 'LP', 'PL', 'PO']
const PAYOUTS = computed(() => [
  { key: 'cash', label: 'Swish / kontant', sub: 'Ordinarie andel' },
  { key: 'credit', label: 'Butikskredit', sub: `Högre andel: +${cfg.value.creditBonusPct} %` }
] as const)

const fail = (err: any, fallback: string) => {
  errorText.value = err?.data?.statusMessage || fallback
}

onMounted(async () => {
  try {
    cfg.value = await repo.settings()
    pct.value = cfg.value.defaultPct
    open.value = await repo.listOpen()
  } catch (err) {
    fail(err, 'Kunde inte hämta inställningar')
  }
})

// Same maths as the old page and the server (server/utils/kortinkop.ts).
const lineOffer = (c: BuyCard) => Math.floor((c.marketValueKr || 0) * (c.qty || 0) * pct.value / 100)
const cards = computed(() => valuation.value?.cards ?? [])
const buyingCards = computed(() => cards.value.filter((c) => c.buying))
const buying = computed(() => buyingCards.value.reduce((sum, c) => sum + c.qty, 0))
const market = computed(() => buyingCards.value.reduce((sum, c) => sum + (c.marketValueKr || 0) * c.qty, 0))
const offerTotal = computed(() => buyingCards.value.reduce((sum, c) => sum + lineOffer(c), 0))
const bonus = computed(() => (pay.value === 'credit' ? Math.floor(offerTotal.value * cfg.value.creditBonusPct / 100) : 0))
// The valuation fee is paid at the counter and refunded when we buy something.
const feeEffect = computed(() => (offerTotal.value > 0 ? (valuation.value?.feeKr ?? 0) : 0))
const payout = computed(() => offerTotal.value + bonus.value + feeEffect.value)
const kr = (n: number) => `${n.toLocaleString('sv-SE')} kr`

let timer: ReturnType<typeof setTimeout> | undefined
const queueSave = () => {
  clearTimeout(timer)
  timer = setTimeout(save, 800)
}
const save = async () => {
  if (!valuation.value || !canEditKortinkop.value || accepted.value) return
  saving.value = true
  try {
    await repo.save(valuation.value, pct.value, pay.value, cfg.value.creditBonusPct)
  } catch (err) {
    fail(err, 'Kunde inte spara värderingen')
  } finally {
    saving.value = false
  }
}

const start = async () => {
  busy.value = true
  errorText.value = ''
  try {
    valuation.value = await repo.start()
    pct.value = cfg.value.defaultPct
    pay.value = 'cash'
    accepted.value = null
  } catch (err) {
    fail(err, 'Kunde inte starta värderingen')
  } finally {
    busy.value = false
  }
}

const resume = async (id: string) => {
  busy.value = true
  errorText.value = ''
  try {
    const v = await repo.open(id)
    pct.value = v.pct
    pay.value = v.payout
    valuation.value = v
    accepted.value = null
  } catch (err) {
    fail(err, 'Kunde inte öppna värderingen')
  } finally {
    busy.value = false
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, (q) => {
  clearTimeout(searchTimer)
  if (q.trim().length < 2) {
    hits.value = []
    return
  }
  searchTimer = setTimeout(async () => {
    try {
      const res = await repo.searchCards(q.trim())
      hits.value = res.cards
      factors.value = res.factors
    } catch (err) {
      fail(err, 'Sökningen misslyckades')
    }
  }, 350)
})

const priceFor = (base: number | null | undefined, condition: string) => (base == null ? 0 : Math.round(base * (factors.value[condition] ?? 1)))

const addHit = (hit: CardHit) => {
  valuation.value?.cards.push({
    key: `new-${Date.now()}-${hit.id}`, name: hit.name, cardSet: hit.setName, cardNumber: hit.number, condition: 'NM', qty: 1,
    marketValueKr: priceFor(hit.baseKr, 'NM'), buying: true, baseKr: hit.baseKr, imageUrl: hit.imageUrl
  })
  search.value = ''
  hits.value = []
  queueSave()
}

const addManual = () => {
  valuation.value?.cards.push({ key: `new-${Date.now()}`, name: '', cardSet: '', cardNumber: '', condition: 'NM', qty: 1, marketValueKr: 0, buying: true })
  queueSave()
}

const setCondition = (c: BuyCard, condition: string) => {
  c.condition = condition
  if (c.baseKr != null) c.marketValueKr = priceFor(c.baseKr, condition)
  queueSave()
}

const removeCard = (c: BuyCard) => {
  if (!valuation.value) return
  valuation.value.cards = valuation.value.cards.filter((x) => x !== c)
  queueSave()
}

const accept = async () => {
  if (!valuation.value) return
  if (!buyingCards.value.some((c) => c.name.trim())) {
    errorText.value = 'Lägg till minst ett kort som vi köper.'
    return
  }
  if (!valuation.value.customer.trim()) {
    errorText.value = 'Fyll i kundens namn eller telefon först.'
    return
  }
  busy.value = true
  errorText.value = ''
  clearTimeout(timer)
  try {
    await repo.save(valuation.value, pct.value, pay.value, cfg.value.creditBonusPct)
    const res = await repo.accept(valuation.value)
    accepted.value = { batchId: res.batch.id, batchNo: res.batch.batch_no }
  } catch (err) {
    fail(err, 'Kunde inte acceptera erbjudandet')
  } finally {
    busy.value = false
  }
}

const rowsPending = computed(() => cards.value.filter((c) => !c.name.trim()).length)
</script>

<template>
  <div class="p2-buy">
    <header class="p2-head">
      <div class="p2-head-text">
        <span class="p2-eyebrow">Singlar{{ valuation ? ` · ${valuation.number}` : '' }}</span>
        <h1 class="p2-h1">Kortinköp</h1>
      </div>
      <button type="button" class="p2-btn p2-btn--outline p2-btn--pill" :disabled="busy || !canEditKortinkop" @click="start">+ Ny värdering</button>
    </header>

    <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}</p>

    <section v-if="!valuation" class="p2-card">
      <div class="p2-card-head"><h2 class="p2-h2">Pågående värderingar</h2></div>
      <button v-for="o in open" :key="o.id" type="button" class="p2-open-row" @click="resume(o.id)">
        <span class="p2-mono p2-mute" style="font-size: 13px">{{ o.number }}</span>
        <span style="flex: 1 1 auto; text-align: left; font-weight: 600">{{ o.customer_name || 'Ingen kund angiven' }}</span>
        <span class="p2-chip">{{ o.status === 'draft' ? 'Utkast' : o.status === 'offered' ? 'Erbjuden' : 'Accepterad' }}</span>
        <span class="p2-mono" style="font-size: 14px">{{ o.grand_total_kr == null ? '' : kr(Number(o.grand_total_kr)) }}</span>
      </button>
      <p v-if="!open.length" class="p2-empty">Inga pågående värderingar. Tryck "+ Ny värdering" för att börja.</p>
    </section>

    <div v-else class="p2-split">
      <div class="p2-stack" style="flex: 3 1 480px; gap: 18px">
        <section class="p2-card" style="padding: 20px 22px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px">
          <div class="p2-field">
            <label class="p2-label" for="kund">Kund</label>
            <input id="kund" v-model="valuation.customer" type="text" placeholder="Namn eller telefon" class="p2-input" style="font-size: 15px" :disabled="!!accepted" @input="queueSave">
          </div>
          <div class="p2-field">
            <span class="p2-label">Värderingsavgift</span>
            <div style="display: flex; align-items: center; justify-content: space-between; min-height: 48px; padding: 0 14px; border: 1px solid var(--p2-line); border-radius: 10px; background: var(--p2-side)">
              <span class="p2-mono">{{ kr(valuation.feeKr) }}</span>
              <span style="font-size: 13px; color: var(--p2-ok); font-weight: 500">Betald i kassan</span>
            </div>
          </div>
        </section>

        <section class="p2-card" style="overflow: visible" aria-label="Kort i värderingen">
          <div class="p2-card-head" style="flex-wrap: wrap; padding: 16px 20px">
            <h2 class="p2-h2">{{ cards.length }} kort i värderingen</h2>
            <span class="p2-note">{{ saving ? 'Sparar…' : 'Priser från Cardmarket (trend, NM) – justera vid behov' }}</span>
          </div>

          <div v-if="!accepted" style="position: relative; padding: 14px 20px; border-bottom: 1px solid var(--p2-line-soft); display: flex; gap: 10px; flex-wrap: wrap">
            <input v-model="search" type="search" placeholder="Sök kort, t.ex. 'Sol Ring' eller 'MH3 123'" aria-label="Sök kort" class="p2-input" style="flex: 1 1 260px; width: auto; font-size: 15px">
            <button type="button" class="p2-btn p2-btn--sm" @click="addManual">+ Lägg till manuellt</button>
            <ul v-if="hits.length" class="p2-hits">
              <li v-for="h in hits" :key="h.id">
                <button type="button" @click="addHit(h)">
                  <img v-if="h.imageUrl" :src="h.imageUrl" alt="" loading="lazy">
                  <span style="flex: 1 1 auto; text-align: left"><strong>{{ h.name }}</strong><br><small>{{ h.setName }} #{{ h.number }}</small></span>
                  <span class="p2-mono">{{ h.baseKr == null ? 'saknar pris' : kr(h.baseKr) }}</span>
                </button>
              </li>
            </ul>
          </div>

          <div v-for="c in cards" :key="c.key" class="p2-buy-row" :style="{ background: c.buying ? '#ffffff' : 'var(--p2-side)' }">
            <img v-if="c.imageUrl" :src="c.imageUrl" alt="" class="p2-thumb-card">
            <span v-else aria-hidden="true" class="p2-thumb-card" />
            <div style="flex: 1 1 200px; min-width: 0; display: flex; flex-direction: column; gap: 4px">
              <input v-if="c.baseKr == null && !accepted" v-model="c.name" type="text" placeholder="Kortnamn" aria-label="Kortnamn" class="p2-input" style="min-height: 36px; font-size: 14px" @input="queueSave">
              <span v-else style="font-weight: 600" :style="{ textDecoration: c.buying ? 'none' : 'line-through' }">{{ c.name }}</span>
              <span class="p2-note" style="font-size: 13px">{{ [c.cardSet, c.cardNumber ? `#${c.cardNumber}` : ''].filter(Boolean).join(' ') }}</span>
              <div style="display: flex; gap: 8px; align-items: center">
                <select :value="c.condition" aria-label="Skick" class="p2-input" style="width: auto; min-height: 34px; font-size: 13px; padding: 0 8px" :disabled="!!accepted" @change="setCondition(c, ($event.target as HTMLSelectElement).value)">
                  <option v-for="k in CONDITIONS" :key="k" :value="k">{{ k }}</option>
                </select>
                <input v-model.number="c.qty" type="number" min="1" aria-label="Antal" class="p2-input p2-mono" style="width: 64px; min-height: 34px; font-size: 13px; padding: 0 8px" :disabled="!!accepted" @input="queueSave">
                <span class="p2-note">st</span>
              </div>
            </div>
            <div style="display: flex; flex-direction: column; align-items: flex-end; gap: 2px; width: 120px">
              <input v-model.number="c.marketValueKr" type="number" min="0" aria-label="Marknadsvärde" class="p2-input p2-mono" style="width: 100%; min-height: 36px; font-size: 14px; text-align: right; padding: 0 8px" :disabled="!!accepted" @input="queueSave">
              <span class="p2-note" style="font-size: 12px">kr marknadsvärde</span>
            </div>
            <button type="button" class="p2-buy-toggle" :class="{ 'is-on': c.buying }" :aria-pressed="c.buying" :disabled="!!accepted" @click="c.buying = !c.buying; queueSave()">
              {{ c.buying ? 'Köper' : 'Köper inte' }}
            </button>
            <button v-if="!accepted" type="button" class="p2-btn p2-btn--step" style="width: 36px; min-height: 36px; font-size: 16px" aria-label="Ta bort kort" @click="removeCard(c)">×</button>
          </div>
          <p v-if="!cards.length" class="p2-empty">Sök och lägg till kort ovan.</p>
        </section>
      </div>

      <aside class="p2-card p2-card--pad" style="flex: 2 1 320px; gap: 18px; padding: 22px 24px">
        <h2 class="p2-h2">Erbjudande</h2>
        <div class="p2-field" style="gap: 8px">
          <label for="pct" style="display: flex; justify-content: space-between; font-size: 14px; font-weight: 600">
            Andel av marknadsvärde <span class="p2-mono" style="color: var(--p2-accent)">{{ pct }} %</span>
          </label>
          <input id="pct" v-model.number="pct" type="range" min="20" max="80" step="5" style="width: 100%; accent-color: var(--p2-accent)" :disabled="!!accepted" @input="queueSave">
        </div>
        <div role="group" aria-label="Utbetalning" style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px">
          <button v-for="p in PAYOUTS" :key="p.key" type="button" class="p2-pay" :class="{ 'is-on': pay === p.key }" :aria-pressed="pay === p.key" :disabled="!!accepted" @click="pay = p.key; queueSave()">
            <span style="font-size: 15px; font-weight: 600">{{ p.label }}</span>
            <span class="p2-note" style="font-size: 12px">{{ p.sub }}</span>
          </button>
        </div>
        <div style="display: flex; flex-direction: column; gap: 6px; padding: 16px; border-radius: 12px; background: var(--p2-side)">
          <div style="display: flex; justify-content: space-between; font-size: 14px"><span>Kort vi köper</span><span class="p2-mono">{{ buying }} st</span></div>
          <div style="display: flex; justify-content: space-between; font-size: 14px"><span>Marknadsvärde</span><span class="p2-mono">{{ kr(market) }}</span></div>
          <div v-if="bonus" style="display: flex; justify-content: space-between; font-size: 14px"><span>Kreditbonus</span><span class="p2-mono">+{{ kr(bonus) }}</span></div>
          <div v-if="feeEffect" style="display: flex; justify-content: space-between; font-size: 14px"><span>Värderingsavgift återbetalas</span><span class="p2-mono">+{{ kr(feeEffect) }}</span></div>
          <div style="display: flex; justify-content: space-between; align-items: baseline; padding-top: 8px; border-top: 1px solid var(--p2-line)">
            <span style="font-size: 15px; font-weight: 600">Att betala ut</span>
            <span class="p2-mono" style="font-size: 26px; font-weight: 500; color: var(--p2-accent)">{{ kr(payout) }}</span>
          </div>
        </div>
        <div style="display: flex; flex-direction: column; gap: 10px">
          <button v-if="!accepted" type="button" class="p2-btn p2-btn--primary" style="min-height: 52px" :disabled="busy || !canEditKortinkop || rowsPending > 0" @click="accept">
            {{ rowsPending ? 'Fyll i namn på alla kort' : 'Kunden accepterar' }}
          </button>
          <NuxtLink v-else :to="`/portal-2/singlar?batch=${accepted.batchId}`" class="p2-btn p2-btn--ok" style="min-height: 52px">
            Accepterat ✓ – bunt {{ accepted.batchNo == null ? '' : String(accepted.batchNo).padStart(3, '0') }} väntar på skanning
          </NuxtLink>
          <button type="button" class="p2-btn" disabled title="Kommer senare">Skicka erbjudandet till kunden</button>
          <span class="p2-note">Vid accept sparas erbjudandet som accepterat och en ny bunt skapas under Skanna in – skanna korten dit, så slipper du dubbelarbeta.</span>
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.p2-buy { display: flex; flex-direction: column; gap: 22px; }
.p2-open-row { font: inherit; display: flex; align-items: center; gap: 14px; width: 100%; padding: 14px 22px; border: 0; border-bottom: 1px solid var(--p2-line-soft); background: #fff; cursor: pointer; color: var(--p2-text); }
.p2-open-row:hover { background: var(--p2-side); }
.p2-buy-row { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; padding: 12px 20px; border-bottom: 1px solid var(--p2-line-soft); }
.p2-thumb-card { flex: none; width: 40px; height: 56px; border-radius: 4px; background: #e9e6e0; border: 1px solid var(--p2-input); object-fit: cover; }
.p2-buy-toggle { font: inherit; font-size: 13px; font-weight: 600; min-height: 40px; width: 110px; border-radius: 10px; border: 1px solid var(--p2-input); background: #fff; color: var(--p2-mute); cursor: pointer; }
.p2-buy-toggle.is-on { background: var(--p2-ok-bg); color: var(--p2-ok); border-color: var(--p2-ok-line); }
.p2-pay { font: inherit; text-align: left; display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--p2-input); background: #fff; cursor: pointer; color: var(--p2-text); }
.p2-pay.is-on { background: var(--p2-warn-bg); border-color: var(--p2-accent); }
.p2-hits { position: absolute; z-index: 5; left: 20px; right: 20px; top: 66px; margin: 0; padding: 4px; list-style: none; background: #fff; border: 1px solid var(--p2-line); border-radius: 12px; box-shadow: 0 8px 24px rgba(26, 26, 26, 0.12); max-height: 340px; overflow: auto; }
.p2-hits button { font: inherit; display: flex; align-items: center; gap: 12px; width: 100%; padding: 8px 10px; border: 0; border-radius: 8px; background: transparent; cursor: pointer; color: var(--p2-text); }
.p2-hits button:hover { background: var(--p2-side); }
.p2-hits img { width: 32px; height: 44px; object-fit: cover; border-radius: 3px; }
@media (max-width: 520px) { .p2-buy section:first-of-type { grid-template-columns: 1fr !important; } }
</style>
