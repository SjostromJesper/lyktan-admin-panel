<script setup lang="ts">
// QR-kod för XP: skapas inför ett event. Medlemmar skannar den från sin profilsida på butiklyktan.se och får
// XP i spelets skill. En gång per konto. Giltighetstiden väljs när koden skapas (förvalt 3 timmar).
import QRCode from 'qrcode'

definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – QR-kod för XP' })

type Code = { id: string, code: string, title: string, skillId: string, xp: number, active: boolean, createdBy: string | null, createdAt: string, expiresAt: string, claimed: number }
type Claim = { name: string, at: string }

const shopUrl = String(useRuntimeConfig().public.shopUrl || 'https://butiklyktan.se').replace(/\/$/, '')
const { canEditMembers } = usePermissions()
const { data, error, refresh } = await useFetch<{ skills: { id: string, name: string }[], codes: Code[] }>('/api/portal2/konton/qrxp')
const skills = computed(() => data.value?.skills ?? [])
const codes = computed(() => data.value?.codes ?? [])
const skillName = (id: string) => skills.value.find((s) => s.id === id)?.name ?? id

const form = reactive({ skillId: '', xp: 50 as number | string, hours: 3 as number | string, title: '' })
const busy = ref(false)
const errorText = ref('')

// The clock decides what is still open; it ticks so that a code closes on screen by itself.
const now = ref(Date.now())
const isOpen = (c: Code) => c.active && new Date(c.expiresAt).getTime() > now.value
const clock = (iso: string) => new Date(iso).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' })
// När koden slutar gälla om den skapas nu.
const endsAt = computed(() => {
  const hours = Number(form.hours)
  return hours >= 0.5 && hours <= 24 ? clock(new Date(now.value + hours * 3600000).toISOString()) : null
})
const day = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', timeZone: 'Europe/Stockholm' })

// ---- The code shown on screen (and printed) ----
const shown = ref<Code | null>(null)
const claims = ref<Claim[]>([])
const svg = ref('')
const url = computed(() => (shown.value ? `${shopUrl}/xp/${shown.value.code}` : ''))

const loadShown = async () => {
  const id = shown.value?.id
  if (!id) return
  try {
    const res = await $fetch<{ code: Code, claims: Claim[] }>(`/api/portal2/konton/qrxp/${id}`)
    if (shown.value?.id !== id) return
    shown.value = res.code
    claims.value = res.claims
  } catch { /* tried again at the next tick */ }
}

const show = async (c: Code) => {
  claims.value = []
  svg.value = await QRCode.toString(`${shopUrl}/xp/${c.code}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
  shown.value = c
  await loadShown()
}
const closeShown = async () => {
  shown.value = null
  await refresh()
}

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  let ticks = 0
  timer = setInterval(() => {
    now.value = Date.now()
    if (shown.value && ++ticks % 10 === 0 && isOpen(shown.value)) loadShown()
  }, 1000)
})
onBeforeUnmount(() => clearInterval(timer))

const create = async () => {
  if (busy.value) return
  busy.value = true
  errorText.value = ''
  try {
    const res = await $fetch<{ code: Code }>('/api/portal2/konton/qrxp', { method: 'POST', body: { ...form } })
    form.title = ''
    now.value = Date.now()
    await refresh()
    await show(res.code)
  } catch (err: any) {
    errorText.value = err?.data?.statusMessage || 'Kunde inte skapa koden.'
  } finally {
    busy.value = false
  }
}

const stop = async (c: Code) => {
  if (!window.confirm(`Stänga "${c.title}"? Ingen mer kan hämta XP med koden. De som redan gjort det behåller den.`)) return
  errorText.value = ''
  try {
    await $fetch(`/api/portal2/konton/qrxp/${c.id}`, { method: 'PATCH' })
    await Promise.all([refresh(), loadShown()])
  } catch (err: any) {
    errorText.value = err?.data?.statusMessage || 'Kunde inte stänga koden.'
  }
}

const printQr = () => window.print()
</script>

<template>
  <div class="p2-qx">
    <header class="p2-head">
      <div class="p2-head-text">
        <span class="p2-eyebrow">Konton</span>
        <h1 class="p2-h1">QR-kod för XP</h1>
      </div>
    </header>

    <p v-if="error" class="p2-banner p2-banner--error" role="alert">{{ error.data?.statusMessage || 'Kunde inte hämta sidan.' }}</p>
    <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}</p>

    <div class="p2-split">
      <form class="p2-card p2-card--pad" style="flex: 1 1 340px" aria-label="Skapa QR-kod" @submit.prevent="create">
        <h2 class="p2-h2">Skapa en kod inför eventet</h2>
        <label class="p2-field"><span class="p2-label">Vilket spel?</span>
          <select v-model="form.skillId" class="p2-input" required>
            <option value="" disabled>Välj spel…</option>
            <option v-for="s in skills" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select>
        </label>
        <label class="p2-field"><span class="p2-label">Hur många XP?</span>
          <input v-model.number="form.xp" class="p2-input p2-input--mono" type="number" min="1" max="10000" step="1" required>
        </label>
        <label class="p2-field"><span class="p2-label">Hur många timmar ska den gälla?</span>
          <input v-model.number="form.hours" class="p2-input p2-input--mono" type="number" min="0.5" max="24" step="0.5" required>
          <span class="p2-note">{{ endsAt ? `Skapar du den nu gäller den till ${endsAt}.` : 'Välj mellan en halvtimme och 24 timmar.' }}</span>
        </label>
        <label class="p2-field"><span class="p2-label">Namn på eventet (valfritt)</span>
          <input v-model="form.title" class="p2-input" type="text" maxlength="80" placeholder="t.ex. Friday Night Magic">
        </label>
        <button type="submit" class="p2-btn p2-btn--primary" :disabled="busy || !canEditMembers || !form.skillId">{{ busy ? 'Skapar…' : 'Skapa QR-kod' }}</button>
        <p class="p2-note">Tiden räknas från att du skapar koden, så skapa den när eventet börjar. Koden kan bara användas en gång per konto.</p>
      </form>

      <section class="p2-card" style="flex: 2 1 420px" aria-label="Senaste koderna">
        <div class="p2-card-head"><h2 class="p2-h2">Senaste koderna</h2></div>
        <div v-for="c in codes" :key="c.id" class="p2-qx-row">
          <div style="display: flex; flex-direction: column; min-width: 0; flex: 1 1 200px">
            <strong>{{ c.title }}</strong>
            <span class="p2-note">{{ skillName(c.skillId) }} · {{ c.xp }} XP · {{ c.claimed }} har hämtat</span>
            <span class="p2-note">{{ day(c.createdAt) }} {{ clock(c.createdAt) }}–{{ clock(c.expiresAt) }}</span>
          </div>
          <span class="p2-chip" :class="isOpen(c) ? 'p2-chip--ok' : ''">{{ isOpen(c) ? 'Öppen' : c.active ? 'Utgången' : 'Stängd' }}</span>
          <button type="button" class="p2-btn p2-btn--sm" @click="show(c)">{{ isOpen(c) ? 'Visa QR' : 'Visa' }}</button>
        </div>
        <p v-if="!codes.length" class="p2-empty">Inga koder skapade än.</p>
      </section>
    </div>

    <dialog v-if="shown" open class="p2-qx-dlg" aria-label="QR-kod">
      <div class="p2-qx-box">
        <span class="p2-eyebrow">Skanna från din profil på butiklyktan.se</span>
        <h2 class="p2-qx-title">{{ shown.title }}</h2>
        <strong>+{{ shown.xp }} XP i {{ skillName(shown.skillId) }}</strong>
        <div v-if="isOpen(shown)" class="p2-qx-code" v-html="svg" />
        <p v-else class="p2-banner p2-banner--error">{{ shown.active ? 'Koden har gått ut.' : 'Koden är stängd.' }}</p>
        <span class="p2-note">Gäller till {{ clock(shown.expiresAt) }} · en gång per konto</span>

        <div class="p2-noprint" style="display: flex; flex-direction: column; gap: 8px; align-self: stretch; align-items: center">
          <strong role="status">{{ claims.length }} har hämtat XP</strong>
          <span v-if="claims.length" class="p2-note">{{ claims.map((x) => x.name).join(', ') }}</span>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
            <button v-if="isOpen(shown)" type="button" class="p2-btn p2-btn--sm" @click="printQr">Skriv ut</button>
            <button v-if="isOpen(shown)" type="button" class="p2-btn p2-btn--sm" :disabled="!canEditMembers" @click="stop(shown)">Stäng koden</button>
            <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" @click="closeShown">Klar</button>
          </div>
          <span class="p2-mono" style="font-size: 12px; word-break: break-all">{{ url }}</span>
        </div>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.p2-qx { display: flex; flex-direction: column; gap: 20px; }
.p2-qx-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 14px 22px; border-bottom: 1px solid var(--p2-line-soft); }
.p2-qx-dlg { position: fixed; inset: 0; z-index: 50; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 16px; border: 0; background: rgba(26, 26, 26, 0.45); display: flex; align-items: center; justify-content: center; }
.p2-qx-box { background: #fff; color: var(--p2-text); border-radius: 16px; padding: 24px; width: min(560px, 100%); max-height: 100%; overflow: auto; display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; }
.p2-qx-title { font-size: 28px; font-weight: 600; margin: 0; }
.p2-qx-code { width: min(420px, 100%, 55vh); aspect-ratio: 1; flex: none; }
.p2-qx-code :deep(svg) { width: 100%; height: 100%; display: block; }
@media print {
  .p2-qx > :not(.p2-qx-dlg) { display: none; }
  .p2-qx-dlg { position: static; background: #fff; padding: 0; }
  .p2-qx-box { width: 100%; max-height: none; }
  .p2-qx-code { width: 130mm; }
}
</style>
