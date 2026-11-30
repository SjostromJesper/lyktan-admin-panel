<script setup lang="ts">
// Speltid: vem som har checkat in på sina bord och hur mycket de har spelat (bokningens längd).
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Speltid' })

type Data = {
  totals: { visits: number, minutes: number, members: number }
  members: { id: string, name: string, visits: number, minutes: number, last: string }[]
  visits: { id: string, name: string, date: string, start: string, end: string, table: string, minutes: number, checkedInAt: string, checkedInBy: string | null }[]
}

const days = ref(30)
const { data, error, status } = await useFetch<Data>('/api/portal2/speltid', { query: { days } })

const hours = (min: number) => `${(min / 60).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} h`
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' })
const clock = (iso: string) => new Date(iso).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' })
</script>

<template>
  <div class="p2-st">
    <header class="p2-head">
      <div class="p2-head-text">
        <span class="p2-eyebrow">Butik</span>
        <h1 class="p2-h1">Speltid</h1>
      </div>
      <div class="p2-seg" role="group" aria-label="Period">
        <button v-for="d in [30, 90, 365]" :key="d" type="button" :aria-pressed="days === d" @click="days = d">{{ d === 365 ? '1 år' : `${d} dagar` }}</button>
      </div>
    </header>

    <p v-if="error" class="p2-banner p2-banner--error" role="alert">{{ error.data?.statusMessage || 'Kunde inte hämta speltiden.' }}</p>

    <template v-else-if="data">
      <div class="p2-st-totals" :style="{ opacity: status === 'pending' ? 0.6 : 1 }">
        <div class="p2-card p2-card--pad"><span class="p2-note">Besök</span><strong>{{ data.totals.visits }}</strong></div>
        <div class="p2-card p2-card--pad"><span class="p2-note">Speltid</span><strong>{{ hours(data.totals.minutes) }}</strong></div>
        <div class="p2-card p2-card--pad"><span class="p2-note">Medlemmar</span><strong>{{ data.totals.members }}</strong></div>
      </div>

      <div class="p2-split">
        <section class="p2-card p2-table-scroll" style="flex: 1 1 360px" aria-label="Per medlem">
          <div class="p2-card-head"><h2 class="p2-h2">Per medlem</h2></div>
          <table v-if="data.members.length" class="p2-st-table">
            <thead><tr><th>Medlem</th><th>Besök</th><th>Speltid</th><th>Senast</th></tr></thead>
            <tbody><tr v-for="m in data.members" :key="m.id"><td>{{ m.name }}</td><td>{{ m.visits }}</td><td>{{ hours(m.minutes) }}</td><td>{{ day(m.last) }}</td></tr></tbody>
          </table>
          <p v-else class="p2-empty">Ingen har checkat in under perioden.</p>
        </section>

        <section class="p2-card p2-table-scroll" style="flex: 2 1 460px" aria-label="Logg">
          <div class="p2-card-head"><h2 class="p2-h2">Logg</h2></div>
          <table v-if="data.visits.length" class="p2-st-table">
            <thead><tr><th>Datum</th><th>Medlem</th><th>Bord</th><th>Bokad tid</th><th>Incheckad</th></tr></thead>
            <tbody>
              <tr v-for="v in data.visits" :key="v.id">
                <td>{{ day(v.date) }}</td><td>{{ v.name }}</td><td>{{ v.table }}</td><td>{{ v.start }}–{{ v.end }}</td>
                <td :title="v.checkedInBy ?? ''">{{ clock(v.checkedInAt) }}</td>
              </tr>
            </tbody>
          </table>
          <p v-else class="p2-empty">Inget i loggen än.</p>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.p2-st { display: flex; flex-direction: column; gap: 20px; }
.p2-st-totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
.p2-st-totals strong { font-size: 30px; font-weight: 600; }
.p2-st-table { width: 100%; border-collapse: collapse; font-size: 14px; }
.p2-st-table th, .p2-st-table td { text-align: left; padding: 10px 22px 10px 0; border-bottom: 1px solid var(--p2-line-soft); white-space: nowrap; }
.p2-st-table th:first-child, .p2-st-table td:first-child { padding-left: 22px; }
.p2-st-table th { font-size: 13px; color: var(--p2-mute); font-weight: 600; }
</style>
