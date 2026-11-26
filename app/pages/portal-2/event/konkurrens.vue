<script setup lang="ts">
// One Piece events at nearby shops (Bandai TCG+), grouped by day, with days where Butik Lyktan's
// event clashes with another shop's event highlighted.
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – One Piece i närheten' })

type Ev = { id: number, shopId: number, shop: string, own: boolean, date: string, time: string, title: string, city: string, maxPlayers: number | null, feeSek: number | null, canceled: boolean, url: string, missing?: boolean }
type Result = { migrated: boolean, today: string, shops: { id: number, name: string, own: boolean }[], links: { id: number, name: string, url: string }[], events: Ev[], missingInBandai: { key: string, date: string, time: string, title: string, source: string, web: boolean, shopifyUrl: string | null }[], importedAt: string | null, importedBy: string | null }

const { data, error, refresh, status } = await useFetch<Result>('/api/portal2/bandai-events')
const { canEditEvents } = usePermissions()

const onlyClashes = ref(false)
// Paste import: the user opens the links in a browser and pastes the text; nothing is fetched automatically.
const pasteOpen = ref(false)
const raw = ref('')
const saving = ref(false)
const pasteError = ref('')
const pasteOk = ref('')

const savePaste = async () => {
  saving.value = true
  pasteError.value = ''
  pasteOk.value = ''
  try {
    const res = await $fetch<{ saved: number, shops: string[] }>('/api/portal2/bandai-events', { method: 'POST', body: { raw: raw.value } })
    pasteOk.value = `${res.saved} event sparade från ${res.shops.join(', ')}.`
    raw.value = ''
    pasteOpen.value = false
    await refresh()
  } catch (err: any) {
    pasteError.value = err?.data?.statusMessage || 'Kunde inte spara.'
  } finally {
    saving.value = false
  }
}

const WD = ['söndag', 'måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag']
const MON = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december']
const dayLabel = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`)
  return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`
}

// Group live (not cancelled) and cancelled events by day.
const days = computed(() => {
  const map = new Map<string, Ev[]>()
  const mine: Ev[] = (data.value?.missingInBandai ?? []).map((m, i) => ({
    id: -1 - i, shopId: 18679, shop: 'Butik Lyktan', own: true, date: m.date, time: m.time, title: m.title, city: 'Järfälla',
    maxPlayers: null, feeSek: null, canceled: false, url: m.shopifyUrl ?? '#', missing: true
  }))
  for (const e of [...(data.value?.events ?? []), ...mine]) map.set(e.date, [...(map.get(e.date) ?? []), e])

  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, events]) => {
      const live = events.filter((e) => !e.canceled)
      const ownLive = live.filter((e) => e.own)
      const others = [...new Set(live.filter((e) => !e.own).map((e) => e.shop))]
      return {
        date,
        events,
        // Clash = we have an event that day and at least one other shop does too.
        clash: ownLive.length > 0 && others.length > 0,
        others,
        shopsThatDay: [...new Set(live.map((e) => e.shop))]
      }
    })
})

const shown = computed(() => (onlyClashes.value ? days.value.filter((d) => d.clash) : days.value))
const clashDays = computed(() => days.value.filter((d) => d.clash))
const ownDays = computed(() => days.value.filter((d) => d.events.some((e) => e.own && !e.canceled)))
const shopCounts = computed(() => (data.value?.shops ?? []).map((s) => ({ ...s, count: (data.value?.events ?? []).filter((e) => e.shopId === s.id && !e.canceled).length })))

const updated = computed(() => (data.value?.importedAt ? new Date(data.value.importedAt).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Stockholm' }) : ''))
const ageDays = computed(() => (data.value?.importedAt ? Math.floor((Date.now() - new Date(data.value.importedAt).getTime()) / 86400000) : null))
const SHOP_COLORS: Record<string, string> = { 'Butik Lyktan': '#c43c00', Speltrollet: '#1d4ed8', Alphaspel: '#1f6b3a', "Dragon's Lair": '#6d28d9', 'Miniature Metropolis': '#8a6100' }
</script>

<template>
  <div class="p2-comp">
    <header class="p2-head">
      <div class="p2-head-text">
        <NuxtLink to="/portal-2/event" style="font-size: 14px">← Event</NuxtLink>
        <h1 class="p2-h1">One Piece i närheten</h1>
        <span class="p2-note" style="font-size: 14px">Kommande tre månader · {{ updated ? `inklistrat ${updated}` : 'inget inklistrat än' }}</span>
      </div>
      <button type="button" class="p2-btn p2-btn--outline p2-btn--pill" :disabled="!canEditEvents || (data && !data.migrated)" @click="pasteOpen = !pasteOpen">{{ pasteOpen ? 'Stäng' : 'Uppdatera listan' }}</button>
    </header>

    <p v-if="error" class="p2-banner p2-banner--error" role="alert">Kunde inte hämta de sparade eventen.</p>
    <p v-if="data && !data.migrated" class="p2-banner">Sidan sparar det du klistrar in först när migration 0048 är körd i Supabase.</p>
    <p v-if="pasteOk" class="p2-banner" role="status">{{ pasteOk }}</p>
    <p v-if="ageDays !== null && ageDays >= 7" class="p2-banner" role="note">Listan är {{ ageDays }} dagar gammal – uppdatera den för att se nya event.</p>

    <section v-if="pasteOpen && data" class="p2-card p2-card--pad" aria-label="Uppdatera listan">
      <h2 class="p2-h2">Uppdatera listan</h2>
      <ol style="margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 6px; font-size: 14px">
        <li>Öppna varje länk nedan i webbläsaren. Du ser text som börjar med <span class="p2-mono">{"success":</span>.</li>
        <li>Markera allt (Cmd+A), kopiera (Cmd+C) och klistra in i rutan. Du kan klistra in alla fem efter varandra.</li>
        <li>Tryck Spara. Listan ersätts med det du klistrade in.</li>
      </ol>
      <div style="display: flex; flex-wrap: wrap; gap: 8px">
        <a v-for="l in data.links" :key="l.id" :href="l.url" target="_blank" rel="noopener" class="p2-btn p2-btn--sm">{{ l.name }} ↗</a>
      </div>
      <textarea v-model="raw" rows="8" class="p2-input p2-input--mono" style="font-size: 12px" placeholder='Klistra in texten här ({"success":{"code":200,"event_list":[…' aria-label="Inklistrad text" />
      <p v-if="pasteError" class="p2-banner p2-banner--error" role="alert">{{ pasteError }}</p>
      <div style="display: flex; gap: 8px; justify-content: flex-end">
        <button type="button" class="p2-btn p2-btn--sm" @click="pasteOpen = false">Avbryt</button>
        <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="saving || !raw.trim()" @click="savePaste">{{ saving ? 'Sparar…' : 'Spara' }}</button>
      </div>
    </section>

    <section v-if="data" class="p2-sum">
      <div class="p2-card p2-sum-card" :class="{ 'is-alert': clashDays.length }">
        <span class="p2-note">Dagar där vi krockar</span>
        <span class="p2-sum-v">{{ clashDays.length }}</span>
        <span class="p2-note">{{ clashDays.length ? clashDays.map((d) => dayLabel(d.date).replace(/^\S+ /, '')).join(' · ') : 'Inga krockar' }}</span>
      </div>
      <div class="p2-card p2-sum-card">
        <span class="p2-note">Våra eventdagar</span>
        <span class="p2-sum-v">{{ ownDays.length }}</span>
        <span class="p2-note">av {{ days.length }} dagar med event</span>
        <span v-if="data?.missingInBandai.length" class="p2-note" style="color: var(--p2-warn)">{{ data.missingInBandai.length }} av våra event saknas på Bandai TCG+</span>
      </div>
      <div class="p2-card p2-sum-card" style="flex: 2 1 320px">
        <span class="p2-note">Event per butik</span>
        <div style="display: flex; flex-wrap: wrap; gap: 8px 14px">
          <span v-for="s in shopCounts" :key="s.id" style="display: inline-flex; align-items: center; gap: 6px; font-size: 14px">
            <span aria-hidden="true" style="width: 10px; height: 10px; border-radius: 3px" :style="{ background: SHOP_COLORS[s.name] }" />{{ s.name }} <strong class="p2-mono">{{ s.count }}</strong>
          </span>
        </div>
      </div>
    </section>

    <div class="p2-seg" role="group" aria-label="Visa" style="align-self: flex-start">
      <button type="button" :aria-pressed="!onlyClashes" @click="onlyClashes = false">Alla dagar</button>
      <button type="button" :aria-pressed="onlyClashes" @click="onlyClashes = true">Bara krockar ({{ clashDays.length }})</button>
    </div>

    <section aria-label="Event per dag" style="display: flex; flex-direction: column; gap: 12px">
      <article v-for="d in shown" :key="d.date" class="p2-day" :class="{ 'is-clash': d.clash }">
        <header class="p2-day-head">
          <h2 style="font-size: 17px; font-weight: 600; text-transform: capitalize">{{ dayLabel(d.date) }}</h2>
          <span v-if="d.clash" class="p2-clash">KROCK · {{ d.others.join(', ') }} har event samma dag</span>
          <span v-else-if="d.shopsThatDay.length > 1" class="p2-chip">{{ d.shopsThatDay.length }} butiker</span>
        </header>
        <a v-for="e in d.events" :key="e.id" :href="e.url" target="_blank" rel="noopener" class="p2-row-ev" :class="{ 'is-own': e.own, 'is-canceled': e.canceled }">
          <span class="p2-mono" style="width: 52px; font-size: 14px">{{ e.time }}</span>
          <span aria-hidden="true" style="width: 10px; height: 10px; border-radius: 3px; flex: none" :style="{ background: SHOP_COLORS[e.shop] }" />
          <span style="flex: 1 1 200px; min-width: 0; display: flex; flex-direction: column">
            <span style="font-weight: 600">{{ e.shop }}</span>
            <span class="p2-note">{{ e.title }}{{ e.city ? ` · ${e.city}` : '' }}</span>
          </span>
          <span v-if="e.canceled" class="p2-chip p2-chip--warn">Inställt</span>
          <span v-if="e.missing" class="p2-chip p2-chip--warn">Vårt event – saknas på Bandai TCG+</span>
          <span v-if="e.maxPlayers" class="p2-note p2-mono">max {{ e.maxPlayers }}</span>
          <span v-if="e.feeSek != null" class="p2-note p2-mono">{{ e.feeSek }} kr</span>
        </a>
      </article>
      <p v-if="data && !shown.length" class="p2-card p2-empty">{{ onlyClashes ? 'Inga krockar de kommande tre månaderna.' : 'Inga event än – tryck "Uppdatera listan" och klistra in.' }}</p>
      <p v-if="status === 'pending'" class="p2-note">Hämtar…</p>
    </section>

    <p class="p2-note">Källa: Bandai TCG+ (ONE PIECE CARD GAME, Sverige). Butikerna är Butik Lyktan, Speltrollet, Alphaspel, Dragon's Lair och Miniature Metropolis. Listan uppdateras genom att du klistrar in den – inget hämtas automatiskt.</p>
  </div>
</template>

<style scoped>
.p2-comp { display: flex; flex-direction: column; gap: 20px; }
.p2-sum { display: flex; flex-wrap: wrap; gap: 14px; }
.p2-sum-card { flex: 1 1 200px; padding: 16px 20px; display: flex; flex-direction: column; gap: 6px; }
.p2-sum-card.is-alert { border-color: var(--p2-accent); background: var(--p2-warn-bg); }
.p2-sum-v { font-size: 34px; font-weight: 600; line-height: 1; }
.p2-day { border: 1px solid var(--p2-line); border-radius: 16px; overflow: hidden; background: #fff; }
.p2-day.is-clash { border: 2px solid var(--p2-accent); }
.p2-day-head { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px 18px; background: var(--p2-side); border-bottom: 1px solid var(--p2-line); }
.p2-day.is-clash .p2-day-head { background: var(--p2-warn-bg); }
.p2-clash { font-size: 12px; font-weight: 700; letter-spacing: 0.04em; padding: 4px 10px; border-radius: 999px; background: var(--p2-accent); color: #fff; }
.p2 a.p2-row-ev { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px 18px; border-bottom: 1px solid var(--p2-line-soft); color: var(--p2-text); text-decoration: none; min-height: 52px; }
.p2 a.p2-row-ev:last-child { border-bottom: 0; }
.p2 a.p2-row-ev:hover { background: var(--p2-side); color: var(--p2-text); }
.p2 a.p2-row-ev.is-own { background: #fffaf6; }
.p2 a.p2-row-ev.is-canceled { opacity: 0.55; text-decoration: line-through; }
</style>
