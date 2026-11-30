<script setup lang="ts">
import jsQR from 'jsqr'

const emit = defineEmits<{ close: [], checkedIn: [] }>()

type VerifyResult = {
  approved: boolean
  reason: 'not_found' | 'expired' | 'never_activated' | null
  member?: { name: string; tier: 'litet' | 'stort' | null; expiryDate: string | null }
  /** Dagens bokningar; null om incheckningen inte är upplagd i databasen. */
  bookings?: { id: string; start: string; end: string; table: string; partySize: number | null; checkedInAt: string | null }[] | null
}

const videoEl = ref<HTMLVideoElement | null>(null)
const canvasEl = ref<HTMLCanvasElement | null>(null)

const cameraError = ref('')
const scanning = ref(false)
const result = ref<VerifyResult | null>(null)
const verifying = ref(false)

let stream: MediaStream | null = null
let frameHandle: number | null = null

const stopCamera = () => {
  if (frameHandle !== null) {
    cancelAnimationFrame(frameHandle)
    frameHandle = null
  }
  if (stream) {
    stream.getTracks().forEach((track) => track.stop())
    stream = null
  }
}

const scanFrame = () => {
  if (!scanning.value || !videoEl.value || !canvasEl.value) return

  const video = videoEl.value
  const canvas = canvasEl.value

  if (video.readyState === video.HAVE_ENOUGH_DATA) {
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight

    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const code = jsQR(imageData.data, imageData.width, imageData.height)

      if (code?.data) {
        verify(code.data)
        return
      }
    }
  }

  frameHandle = requestAnimationFrame(scanFrame)
}

const startCamera = async () => {
  cameraError.value = ''
  result.value = null

  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })

    if (videoEl.value) {
      videoEl.value.srcObject = stream
      await videoEl.value.play()
    }

    scanning.value = true
    frameHandle = requestAnimationFrame(scanFrame)
  } catch (err: any) {
    cameraError.value = err?.name === 'NotAllowedError'
      ? 'Kameraåtkomst nekades. Tillåt kameran i webbläsaren och försök igen.'
      : 'Kunde inte starta kameran.'
  }
}

// Koden som skannades; behövs för att checka in.
let scanned = ''
const checkingIn = ref('')
const checkinError = ref('')
const clock = (iso: string) => new Date(iso).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' })

const checkIn = async (bookingId: string) => {
  checkingIn.value = bookingId
  checkinError.value = ''
  try {
    await $fetch('/api/members/checkin', { method: 'POST', body: { token: scanned, bookingId } })
    const booking = result.value?.bookings?.find((b) => b.id === bookingId)
    if (booking) booking.checkedInAt = new Date().toISOString()
    emit('checkedIn')
  } catch (err: any) {
    checkinError.value = err?.data?.statusMessage || 'Det gick inte att checka in'
  } finally {
    checkingIn.value = ''
  }
}

const verify = async (token: string) => {
  scanned = token
  checkinError.value = ''
  scanning.value = false
  stopCamera()
  verifying.value = true

  try {
    result.value = await $fetch<VerifyResult>('/api/members/verify', {
      method: 'POST',
      body: { token }
    })
  } catch (err: any) {
    result.value = { approved: false, reason: null }
  } finally {
    verifying.value = false
  }
}

const scanAgain = () => {
  result.value = null
  startCamera()
}

const close = () => {
  stopCamera()
  emit('close')
}

const onKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') close()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  startCamera()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  stopCamera()
})

// Gratiskonto: personen finns men har aldrig haft medlemskap. Bokningen går att checka in ändå.
const isFreeAccount = computed(() => result.value?.reason === 'never_activated' && !result.value.member?.tier)

const reasonLabel = (reason: VerifyResult['reason']) => {
  if (reason === 'expired') return 'Medlemskapet har gått ut'
  if (reason === 'never_activated') return 'Medlemskapet har aldrig aktiverats'
  if (reason === 'not_found') return 'Okänd QR-kod'
  return 'Kunde inte verifiera'
}
</script>

<template>
  <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" @click.self="close">
    <div class="max-h-full w-full max-w-sm overflow-y-auto rounded-2xl bg-lyktan-paper p-6 shadow-xl">
      <div class="mb-4 flex items-center justify-between">
        <h1 class="text-lg font-semibold text-lyktan-ink">Skanna medlemskort</h1>
        <button type="button" aria-label="Stäng" class="text-lyktan-mute hover:text-lyktan-ink" @click="close">✕</button>
      </div>

      <div v-if="!result" class="overflow-hidden rounded-xl bg-black">
        <video ref="videoEl" class="aspect-square w-full object-cover" muted playsinline />
      </div>
      <canvas ref="canvasEl" class="hidden" />

      <p v-if="cameraError" class="mt-4 text-sm text-[var(--bad)]">{{ cameraError }}</p>
      <p v-else-if="!result && scanning" class="mt-4 text-center text-sm text-lyktan-mute">Rikta kameran mot QR-koden…</p>
      <p v-else-if="verifying" class="mt-4 text-center text-sm text-lyktan-mute">Kontrollerar…</p>

      <div v-if="result" class="mt-2 rounded-xl p-6 text-center" :class="result.approved ? 'bg-[var(--ok-soft)]' : isFreeAccount ? 'bg-[var(--paper)]' : 'bg-[var(--bad-soft)]'">
        <p class="text-2xl font-semibold" :class="result.approved ? 'text-[var(--ok)]' : isFreeAccount ? 'text-lyktan-ink' : 'text-[var(--bad)]'">
          {{ result.approved ? 'Godkänd' : isFreeAccount ? 'Inget medlemskap' : 'Nekad' }}
        </p>
        <p v-if="result.member" class="mt-2 text-sm text-lyktan-ink">
          {{ result.member.name }}<template v-if="result.member.tier"> · {{ TIER_LABELS[result.member.tier] }}</template>
        </p>
        <p v-if="!result.approved && !isFreeAccount" class="mt-1 text-sm text-lyktan-mute">{{ reasonLabel(result.reason) }}</p>

        <div v-if="result.member" class="mt-4 space-y-2 text-left">
          <p v-if="result.bookings === null" class="text-sm text-lyktan-mute">Incheckning kräver migration 0061 i Supabase.</p>
          <p v-else-if="!result.bookings?.length" class="text-center text-sm text-lyktan-mute">Ingen bokning idag.</p>
          <div v-for="b in result.bookings ?? []" :key="b.id" class="flex items-center justify-between gap-3 rounded-lg bg-lyktan-paper px-3 py-2">
            <span class="text-sm text-lyktan-ink">
              <strong>{{ b.table || 'Bord' }}</strong><br>
              {{ b.start }}–{{ b.end }}<template v-if="b.partySize"> · {{ b.partySize }} pers</template>
            </span>
            <span v-if="b.checkedInAt" class="text-sm font-semibold text-[var(--ok)]">Incheckad {{ clock(b.checkedInAt) }}</span>
            <button
              v-else
              type="button"
              class="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-lyktan-ink px-4 text-sm font-medium text-[var(--paper)] disabled:opacity-60"
              :disabled="!!checkingIn"
              @click="checkIn(b.id)"
            >
              {{ checkingIn === b.id ? 'Checkar in…' : 'Checka in' }}
            </button>
          </div>
          <p v-if="checkinError" class="text-sm text-[var(--bad)]" role="alert">{{ checkinError }}</p>
        </div>

        <button
          type="button"
          class="mt-5 inline-flex min-h-9 items-center justify-center rounded-lg bg-lyktan-ink px-5 text-sm font-medium text-[var(--paper)] transition hover:bg-black"
          @click="scanAgain"
        >
          Skanna igen
        </button>
      </div>
    </div>
  </div>
</template>
