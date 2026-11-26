<script setup lang="ts">
// Mobile-first card picker — no sidebar (layout renders it bare).
definePageMeta({ layout: 'portal2', p2Bare: true })
useHead({ title: 'Lyktan Admin – Plocka order' })

const repo = usePickRepo()
const route = useRoute()
const { canEditScan } = usePermissions()

const orders = ref<PickOrder[]>([])
const order = ref<PickOrder | null>(null)
const loading = ref(true)
const errorText = ref('')
const busy = ref(false)

const index = ref(0)
const picked = ref<PickCard[]>([])
const missed = ref<PickCard[]>([])
const dx = ref(0)
const startX = ref<number | null>(null)

const cards = computed(() => order.value?.cards ?? [])
const total = computed(() => cards.value.length)
const done = computed(() => order.value !== null && index.value >= total.value)
const card = computed(() => cards.value[Math.min(index.value, total.value - 1)])
const color = computed(() => (card.value?.shelf ? SHELF_COLORS[card.value.shelf] : '#9a958d'))
const progressText = computed(() => `${Math.min(index.value, total.value)} av ${total.value}`)
const progressPct = computed(() => (total.value ? `${Math.round((Math.min(index.value, total.value) / total.value) * 100)}%` : '0%'))

const select = (o: PickOrder | null) => {
  order.value = o
  index.value = 0
  picked.value = []
  missed.value = []
  dx.value = 0
  startX.value = null
}

onMounted(async () => {
  try {
    orders.value = await repo.loadOrders()
    const wanted = typeof route.query.order === 'string' ? route.query.order : null
    select(orders.value.find((o) => o.orderName === wanted) ?? orders.value[0] ?? null)
  } catch (err: any) {
    errorText.value = err?.data?.statusMessage || 'Kunde inte hämta ordrar'
  } finally {
    loading.value = false
  }
})

const next = async (found: boolean) => {
  if (busy.value || !card.value || !order.value) return
  busy.value = true
  errorText.value = ''

  try {
    if (found) {
      await repo.markPicked(card.value, order.value.orderName)
      picked.value.push(card.value)
    } else {
      missed.value.push(card.value)
    }
    index.value++
  } catch (err: any) {
    errorText.value = err?.data?.statusMessage || 'Kunde inte spara – försök igen.'
  } finally {
    dx.value = 0
    startX.value = null
    busy.value = false
  }
}

const down = (e: PointerEvent) => {
  startX.value = e.clientX
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
}
const move = (e: PointerEvent) => {
  if (startX.value != null) dx.value = e.clientX - startX.value
}
const up = () => {
  if (startX.value == null) return
  const d = dx.value
  if (d > 90) next(true)
  else if (d < -90) next(false)
  else {
    dx.value = 0
    startX.value = null
  }
}

// Undo: copies picked in this round go back on sale.
const reset = async () => {
  busy.value = true
  errorText.value = ''
  try {
    for (const c of picked.value) await repo.undoPicked(c)
    select(order.value)
  } catch (err: any) {
    errorText.value = err?.data?.statusMessage || 'Kunde inte ångra'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="p2-pick-screen">
    <header style="display: flex; align-items: center; justify-content: space-between; gap: 10px">
      <NuxtLink to="/portal-2" style="display: inline-flex; align-items: center; min-height: 44px; font-size: 15px">← Tillbaka</NuxtLink>
      <span class="p2-eyebrow">{{ order ? `${order.orderName} · Webshop` : '' }}</span>
    </header>

    <div style="display: flex; flex-direction: column; gap: 8px">
      <div style="display: flex; justify-content: space-between; align-items: baseline">
        <h1 style="font-size: 24px; font-weight: 600">Plocka order</h1>
        <span style="font-size: 14px; color: var(--p2-chip-text)">{{ progressText }}</span>
      </div>
      <div aria-hidden="true" style="height: 6px; border-radius: 999px; background: var(--p2-line); overflow: hidden">
        <div style="height: 6px; border-radius: 999px; background: var(--p2-accent); transition: width 0.2s" :style="{ width: progressPct }" />
      </div>
    </div>

    <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}</p>

    <div v-if="orders.length > 1" style="display: flex; gap: 8px; overflow-x: auto">
      <button v-for="o in orders" :key="o.orderName" type="button" class="p2-chip" :style="{ border: 0, cursor: 'pointer', fontWeight: o.orderName === order?.orderName ? 700 : 400 }" @click="select(o)">{{ o.orderName }}</button>
    </div>

    <div v-if="!loading && !order" class="p2-done">
      <span style="font-size: 22px; font-weight: 600">Inget att plocka</span>
      <span style="font-size: 15px; color: var(--p2-chip-text)">Inga webshop-ordrar med singlar väntar på att plockas.</span>
    </div>

    <div
      v-else-if="order && !done && card"
      class="p2-swipe"
      :style="{ transform: `translateX(${dx}px) rotate(${dx / 25}deg)`, transition: startX == null ? 'transform 0.2s' : 'none' }"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="up"
    >
      <div style="display: flex; align-items: center; gap: 12px; padding: 14px; border-radius: 14px; color: #fff" :style="{ background: color }">
        <span style="font-size: 13px; text-transform: uppercase; letter-spacing: 0.08em">{{ card.shelf ? `${card.shelf} hylla` : 'Hylla okänd' }}</span>
        <span class="p2-mono" style="font-size: 30px; font-weight: 500; margin-left: auto">{{ card.tag }}</span>
      </div>
      <img v-if="card.imageUrl" :src="card.imageUrl" alt="" class="p2-cardimg" draggable="false">
      <div v-else aria-hidden="true" class="p2-cardimg">Ingen kortbild</div>
      <div style="display: flex; flex-direction: column; gap: 2px">
        <span style="font-size: 22px; font-weight: 600">{{ card.name }}</span>
        <span class="p2-mute" style="font-size: 14px">{{ card.info }}</span>
      </div>
      <div class="p2-note" style="display: flex; justify-content: space-between">
        <span>← Hittar inte</span>
        <span>Plockad →</span>
      </div>
    </div>

    <div v-else-if="order && done" class="p2-done">
      <span style="font-size: 22px; font-weight: 600">{{ missed.length || order.shortage ? `${missed.length + order.shortage} kort hittades inte` : 'Allt plockat' }}</span>
      <span style="font-size: 15px; color: var(--p2-chip-text)">
        {{ missed.length || order.shortage
          ? 'Kontakta köparen eller avbryt just de korten. Korten du hittade är markerade som sålda.'
          : 'Korten är markerade som sålda. Ordern väntar nu på packning.' }}
      </span>
    </div>

    <div v-if="order && !done && card" class="p2-pick-actions">
      <button type="button" class="p2-pick-btn" :disabled="busy" @click="next(false)">Hittar inte</button>
      <button type="button" class="p2-pick-btn p2-pick-btn--go" :disabled="busy || !canEditScan" @click="next(true)">Plockad</button>
    </div>
    <div v-else-if="order && done" class="p2-pick-actions">
      <button type="button" class="p2-pick-btn" :disabled="busy || !picked.length" @click="reset">Ångra</button>
      <NuxtLink to="/portal-2/ordrar" class="p2-pick-btn p2-pick-btn--go">Till packning</NuxtLink>
    </div>
  </div>
</template>

<style scoped>
.p2-pick-screen {
  width: 100%; max-width: 480px; min-height: 100vh; min-height: 100dvh; padding: 20px 18px 24px;
  display: flex; flex-direction: column; gap: 14px; overflow: hidden;
}
.p2-swipe {
  flex: 1 1 auto; display: flex; flex-direction: column; gap: 14px; padding: 16px; background: #fff;
  border: 1px solid var(--p2-line); border-radius: 22px; touch-action: pan-y; user-select: none; cursor: grab;
  box-shadow: 0 8px 24px rgba(26, 26, 26, 0.06);
}
.p2-cardimg {
  flex: 1 1 auto; min-height: 200px; max-height: 46vh; border-radius: 12px; background: #e9e6e0; border: 1px solid var(--p2-input);
  display: flex; align-items: center; justify-content: center; color: var(--p2-mute); font-size: 14px; object-fit: contain; width: 100%;
}
.p2-done {
  flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px;
  padding: 24px; background: #fff; border: 1px solid var(--p2-line); border-radius: 22px; text-align: center;
}
.p2-pick-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.p2 .p2-pick-btn {
  font: inherit; font-size: 16px; font-weight: 600; min-height: 56px; border-radius: 16px; border: 1px solid var(--p2-input);
  background: #fff; color: var(--p2-text); cursor: pointer; display: flex; align-items: center; justify-content: center; text-decoration: none;
}
.p2 .p2-pick-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.p2 .p2-pick-btn--go { border: 0; background: var(--p2-accent); color: #fff; }
.p2 .p2-pick-btn--go:hover { background: var(--p2-accent-hover); color: #fff; }
</style>
