<script setup lang="ts">
// Spel & belöningar: varje spel är en skill på kundernas konton. Här lägger du till nya spel och
// bestämmer vilka belöningar som låses upp vid vilken level. Belöningar kan också gälla kontots level (köp).
definePageMeta({ layout: 'portal2' })
useHead({ title: 'Lyktan Admin – Spel & belöningar' })

type Skill = { id: string, name: string, abbr: string, bg: string, fg: string, keywords: string[], active: boolean, sort: number, members: number, xp: number }
type Reward = { id: string, skillId: string | null, minLevel: number, name: string, description: string, shopifyProductId: string | null, shopifyProductTitle: string | null, active: boolean }

const { canEditMembers } = usePermissions()
const { data, error, refresh } = await useFetch<{ migrated: boolean, skills: Skill[], rewards: Reward[], palette: [string, string][] }>('/api/portal2/konton/spel')
const skills = computed(() => data.value?.skills ?? [])
const rewards = computed(() => data.value?.rewards ?? [])
const palette = computed(() => data.value?.palette ?? [])

const LEVEL = '__level__'
const selId = ref<string>(LEVEL)
const isLevel = computed(() => selId.value === LEVEL)
const sel = computed(() => (isLevel.value ? null : skills.value.find((s) => s.id === selId.value) ?? null))
const shown = computed(() => rewards.value.filter((r) => (isLevel.value ? r.skillId === null : r.skillId === selId.value)).sort((a, b) => a.minLevel - b.minLevel))
const levelRewardCount = computed(() => rewards.value.filter((r) => r.skillId === null).length)
const rewardCount = (id: string) => rewards.value.filter((r) => r.skillId === id).length
const fmt = (n: number) => n.toLocaleString('sv-SE')

const busy = ref(false)
const errorText = ref('')
const notice = ref('')
const run = async (fn: () => Promise<void>, fallback: string) => {
  busy.value = true; errorText.value = ''; notice.value = ''
  try { await fn() } catch (err: any) { errorText.value = err?.data?.statusMessage || fallback } finally { busy.value = false }
}

// --- Nytt spel ------------------------------------------------------------------------------
const add = reactive({ open: false, name: '', keywords: '', error: '' })
const openAdd = () => Object.assign(add, { open: true, name: '', keywords: '', error: '' })
const saveAdd = () => run(async () => {
  add.error = ''
  try {
    const res = await $fetch<{ id: string }>('/api/portal2/konton/spel', { method: 'POST', body: { name: add.name, keywords: add.keywords || add.name } })
    add.open = false
    await refresh()
    selId.value = res.id
    notice.value = 'Spelet är tillagt. Det syns nu som en ny skill på kundernas konton.'
  } catch (err: any) { add.error = err?.data?.statusMessage || 'Kunde inte lägga till spelet.' }
}, 'Kunde inte lägga till spelet.')

// --- Ändra spel -----------------------------------------------------------------------------
const edit = reactive({ name: '', abbr: '', bg: '#F5F3EF', fg: '#3E4454', keywords: '' })
watch(sel, (s) => { if (s) Object.assign(edit, { name: s.name, abbr: s.abbr, bg: s.bg, fg: s.fg, keywords: s.keywords.join(', ') }) }, { immediate: true })
const dirty = computed(() => !!sel.value && (edit.name !== sel.value.name || edit.abbr !== sel.value.abbr || edit.bg.toLowerCase() !== sel.value.bg.toLowerCase() || edit.fg.toLowerCase() !== sel.value.fg.toLowerCase() || edit.keywords !== sel.value.keywords.join(', ')))
const saveSkill = () => run(async () => {
  await $fetch(`/api/portal2/konton/spel/${sel.value!.id}`, { method: 'PATCH', body: { name: edit.name, abbr: edit.abbr, bg: edit.bg, fg: edit.fg, keywords: edit.keywords } })
  notice.value = 'Sparat.'
  await refresh()
}, 'Kunde inte spara.')
const pick = (pair: [string, string]) => Object.assign(edit, { bg: pair[0], fg: pair[1] })
const toggleArchive = () => run(async () => {
  await $fetch(`/api/portal2/konton/spel/${sel.value!.id}`, { method: 'PATCH', body: { active: !sel.value!.active } })
  await refresh()
}, 'Kunde inte ändra.')
const removeSkill = () => run(async () => {
  if (!window.confirm(`Ta bort ${sel.value!.name}? Belöningarna för spelet tas också bort. Det går inte att ångra.`)) return
  await $fetch(`/api/portal2/konton/spel/${sel.value!.id}`, { method: 'DELETE' })
  selId.value = LEVEL
  await refresh()
}, 'Kunde inte ta bort.')

// --- Belöningar -----------------------------------------------------------------------------
const rf = reactive({ open: false, id: '', name: '', description: '', minLevel: 5 as number | string, shopifyProductId: '', shopifyProductTitle: '', error: '' })
const openReward = (r?: Reward) => Object.assign(rf, { open: true, id: r?.id ?? '', name: r?.name ?? '', description: r?.description ?? '', minLevel: r?.minLevel ?? 5, shopifyProductId: r?.shopifyProductId ?? '', shopifyProductTitle: r?.shopifyProductTitle ?? '', error: '' })
const saveReward = () => run(async () => {
  rf.error = ''
  const body = { name: rf.name, description: rf.description, minLevel: Number(rf.minLevel), shopifyProductId: rf.shopifyProductId, shopifyProductTitle: rf.shopifyProductTitle, skillId: isLevel.value ? '' : selId.value }
  try {
    if (rf.id) await $fetch(`/api/portal2/konton/belonningar/${rf.id}`, { method: 'PATCH', body })
    else await $fetch('/api/portal2/konton/belonningar', { method: 'POST', body })
    rf.open = false
    await refresh()
  } catch (err: any) { rf.error = err?.data?.statusMessage || 'Kunde inte spara.' }
}, 'Kunde inte spara.')
const toggleReward = (r: Reward) => run(async () => { await $fetch(`/api/portal2/konton/belonningar/${r.id}`, { method: 'PATCH', body: { active: !r.active } }); await refresh() }, 'Kunde inte ändra.')
const removeReward = (r: Reward) => run(async () => {
  if (!window.confirm(`Ta bort belöningen "${r.name}"?`)) return
  await $fetch(`/api/portal2/konton/belonningar/${r.id}`, { method: 'DELETE' })
  await refresh()
}, 'Kunde inte ta bort.')
</script>

<template>
  <div class="p2-games">
    <header class="p2-head">
      <div class="p2-head-text">
        <span class="p2-eyebrow">Konton</span>
        <h1 class="p2-h1">Spel &amp; belöningar</h1>
      </div>
      <button type="button" class="p2-btn p2-btn--primary p2-btn--pill" :disabled="!canEditMembers || (data && !data.migrated)" @click="openAdd">+ Nytt spel</button>
    </header>

    <p v-if="error" class="p2-banner p2-banner--error" role="alert">Kunde inte hämta spelen.</p>
    <p v-if="data && !data.migrated" class="p2-banner">Spel och belöningar sparas först när migration 0055 är körd i Supabase.</p>
    <p v-if="errorText" class="p2-banner p2-banner--error" role="alert">{{ errorText }}</p>
    <p v-if="notice" class="p2-banner" role="status">{{ notice }}</p>

    <div v-if="data?.migrated" class="p2-split">
      <aside style="flex: 1 1 230px; max-width: 300px; display: flex; flex-direction: column; gap: 10px; min-width: 0">
        <button type="button" class="p2-lcard" :class="{ 'is-on': isLevel }" @click="selId = LEVEL">
          <span style="font-weight: 600; font-size: 15px">Kontots level</span>
          <span class="p2-note">Växer av köp · {{ levelRewardCount }} belöningar</span>
        </button>
        <span class="p2-mono p2-note" style="padding: 6px 4px 0; text-transform: uppercase; letter-spacing: 0.08em">Spel (skills)</span>
        <button v-for="s in skills" :key="s.id" type="button" class="p2-lcard" :class="{ 'is-on': selId === s.id, 'is-off': !s.active }" @click="selId = s.id">
          <span style="display: flex; align-items: center; gap: 10px">
            <span class="p2-badge" :style="{ background: s.bg, color: s.fg }">{{ s.abbr || s.name.slice(0, 3).toUpperCase() }}</span>
            <span style="display: flex; flex-direction: column; min-width: 0"><span style="font-weight: 600; font-size: 15px">{{ s.name }}{{ s.active ? '' : ' (arkiverat)' }}</span><span class="p2-note">{{ s.members }} spelare · {{ rewardCount(s.id) }} belöningar</span></span>
          </span>
        </button>
      </aside>

      <section class="p2-card p2-card--pad" style="flex: 3 1 440px; gap: 20px" aria-label="Valt spel">
        <!-- Spelets egenskaper -->
        <template v-if="sel">
          <div style="display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; align-items: flex-start">
            <div style="display: flex; align-items: center; gap: 12px">
              <span class="p2-badge p2-badge--lg" :style="{ background: edit.bg, color: edit.fg }">{{ edit.abbr || edit.name.slice(0, 3).toUpperCase() }}</span>
              <div style="display: flex; flex-direction: column"><h2 style="font-size: 24px; font-weight: 600">{{ sel.name }}</h2><span class="p2-note">{{ sel.members }} spelare har XP · {{ fmt(sel.xp) }} XP totalt</span></div>
            </div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap">
              <button type="button" class="p2-btn p2-btn--sm" :disabled="busy || !canEditMembers" @click="toggleArchive">{{ sel.active ? 'Arkivera' : 'Återställ' }}</button>
              <button type="button" class="p2-all p2-all--danger" :disabled="busy || !canEditMembers" @click="removeSkill">Ta bort</button>
            </div>
          </div>

          <div class="p2-box">
            <div style="display: grid; grid-template-columns: minmax(0, 2fr) 90px; gap: 10px">
              <div class="p2-field"><label class="p2-label" for="sn">Namn</label><input id="sn" v-model="edit.name" class="p2-input" style="min-height: 44px" maxlength="40" :disabled="!canEditMembers"></div>
              <div class="p2-field"><label class="p2-label" for="sa">Kort</label><input id="sa" v-model="edit.abbr" class="p2-input p2-input--mono" style="min-height: 44px; text-transform: uppercase" maxlength="4" :disabled="!canEditMembers"></div>
            </div>
            <div class="p2-field">
              <span class="p2-label">Färg</span>
              <div style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center">
                <button v-for="(pair, i) in palette" :key="i" type="button" class="p2-swatch" :style="{ background: pair[0], color: pair[1], outline: edit.bg.toLowerCase() === pair[0].toLowerCase() ? '2px solid var(--p2-text)' : 'none' }" :aria-label="`Färg ${i + 1}`" :disabled="!canEditMembers" @click="pick(pair)">Aa</button>
              </div>
            </div>
            <div class="p2-field">
              <label class="p2-label" for="sk">Nyckelord (så hittar vi spelet på produkter och event)</label>
              <input id="sk" v-model="edit.keywords" class="p2-input" style="min-height: 44px" placeholder="t.ex. star wars unlimited, swu" :disabled="!canEditMembers">
              <span class="p2-note" style="font-size: 13px">Skiljs med komma. En produkttagg som är exakt ett nyckelord, eller en titel/tillverkare som innehåller det, räknas som det här spelet.</span>
            </div>
            <div style="display: flex; justify-content: flex-end"><button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="busy || !dirty || !canEditMembers || !edit.name.trim()" @click="saveSkill">Spara</button></div>
          </div>
        </template>
        <template v-else>
          <div style="display: flex; flex-direction: column; gap: 4px">
            <h2 style="font-size: 24px; font-weight: 600">Kontots level</h2>
            <span class="p2-note" style="font-size: 14px">Levelen växer av köp (1 kr = 1 XP). Belöningar här gäller alla kunder och låses upp när kontot når leveln.</span>
          </div>
        </template>

        <!-- Belöningar -->
        <div style="display: flex; flex-direction: column; gap: 8px">
          <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 8px">
            <h3 style="font-size: 16px; font-weight: 600">Belöningar{{ sel ? ` i ${sel.name}` : '' }}</h3>
            <button type="button" class="p2-btn p2-btn--sm" :disabled="busy || !canEditMembers" @click="openReward()">+ Ny belöning</button>
          </div>
          <div v-for="r in shown" :key="r.id" class="p2-rewRow" :class="{ 'is-off': !r.active }">
            <span class="p2-lvl">Lv {{ r.minLevel }}</span>
            <div style="display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto">
              <span style="font-weight: 600">{{ r.name }}{{ r.active ? '' : ' (av)' }}</span>
              <span v-if="r.description" class="p2-note">{{ r.description }}</span>
              <span v-if="r.shopifyProductTitle || r.shopifyProductId" class="p2-note">Produkt: {{ r.shopifyProductTitle || r.shopifyProductId }}</span>
            </div>
            <div style="display: flex; gap: 6px; flex-wrap: wrap">
              <button type="button" class="p2-all" :disabled="busy || !canEditMembers" @click="openReward(r)">Ändra</button>
              <button type="button" class="p2-all" :disabled="busy || !canEditMembers" @click="toggleReward(r)">{{ r.active ? 'Stäng av' : 'Slå på' }}</button>
              <button type="button" class="p2-all p2-all--danger" :disabled="busy || !canEditMembers" @click="removeReward(r)">Ta bort</button>
            </div>
          </div>
          <p v-if="!shown.length" class="p2-note">Inga belöningar än. Kunderna ser dem som "Upplåsningar" och vet hur mycket XP som saknas.</p>
          <p class="p2-note" style="font-size: 13px">Koppling till en produkt visas bara som information tills köpspärren byggs; då kan en belöning bli en riktig spärr i butiken.</p>
        </div>
      </section>
    </div>

    <!-- Nytt spel -->
    <dialog v-if="add.open" open class="p2-dlg" aria-label="Nytt spel">
      <div class="p2-dlg-box">
        <h2 class="p2-h2">Nytt spel</h2>
        <p class="p2-note">Spelet blir en ny skill som alla kunder ser på sitt konto (med 0 XP). Utseendet kan du ändra efteråt.</p>
        <div class="p2-field"><label class="p2-label" for="nn">Namn</label><input id="nn" v-model="add.name" class="p2-input" style="min-height: 44px" maxlength="40" placeholder="t.ex. Star Wars Unlimited" @keydown.enter.prevent="saveAdd"></div>
        <div class="p2-field"><label class="p2-label" for="nk">Nyckelord (valfritt, med komma)</label><input id="nk" v-model="add.keywords" class="p2-input" style="min-height: 44px" placeholder="Förifyllt med namnet"></div>
        <p v-if="add.error" class="p2-banner p2-banner--error" role="alert">{{ add.error }}</p>
        <div style="display: flex; gap: 8px; justify-content: flex-end">
          <button type="button" class="p2-btn p2-btn--sm" @click="add.open = false">Avbryt</button>
          <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="busy || add.name.trim().length < 2" @click="saveAdd">{{ busy ? 'Lägger till…' : 'Lägg till' }}</button>
        </div>
      </div>
    </dialog>

    <!-- Belöning -->
    <dialog v-if="rf.open" open class="p2-dlg" aria-label="Belöning">
      <div class="p2-dlg-box">
        <h2 class="p2-h2">{{ rf.id ? 'Ändra belöning' : 'Ny belöning' }}{{ sel ? ` · ${sel.name}` : ' · kontots level' }}</h2>
        <div class="p2-field"><label class="p2-label" for="rn">Namn</label><input id="rn" v-model="rf.name" class="p2-input" style="min-height: 44px" maxlength="80" placeholder="t.ex. Förtur till prerelease"></div>
        <div class="p2-field"><label class="p2-label" for="rd">Beskrivning (valfritt)</label><input id="rd" v-model="rf.description" class="p2-input" style="min-height: 44px" maxlength="200"></div>
        <div class="p2-field"><label class="p2-label" for="rl">Låses upp vid level</label><input id="rl" v-model="rf.minLevel" type="number" min="1" max="50" class="p2-input p2-input--mono" style="min-height: 44px; width: 120px"></div>
        <fieldset class="p2-opt">
          <legend>Koppla till en produkt (valfritt)</legend>
          <div style="display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 10px">
            <div class="p2-field"><label class="p2-note" for="rt">Produktnamn</label><input id="rt" v-model="rf.shopifyProductTitle" class="p2-input" style="min-height: 44px" maxlength="120"></div>
            <div class="p2-field"><label class="p2-note" for="rp">Produkt-id i Shopify</label><input id="rp" v-model="rf.shopifyProductId" class="p2-input p2-input--mono" style="min-height: 44px" inputmode="numeric" maxlength="40"></div>
          </div>
        </fieldset>
        <p v-if="rf.error" class="p2-banner p2-banner--error" role="alert">{{ rf.error }}</p>
        <div style="display: flex; gap: 8px; justify-content: flex-end">
          <button type="button" class="p2-btn p2-btn--sm" @click="rf.open = false">Avbryt</button>
          <button type="button" class="p2-btn p2-btn--sm p2-btn--primary" :disabled="busy || !rf.name.trim()" @click="saveReward">{{ busy ? 'Sparar…' : 'Spara' }}</button>
        </div>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.p2-games { display: flex; flex-direction: column; gap: 20px; }
.p2-lcard { font: inherit; text-align: left; display: flex; flex-direction: column; gap: 6px; padding: 12px 16px; border: 2px solid var(--p2-line); border-radius: 14px; background: #fff; color: var(--p2-text); cursor: pointer; }
.p2-lcard.is-on { border-color: var(--p2-accent); }
.p2-lcard.is-off { opacity: 0.6; }
.p2-badge { flex: none; width: 40px; height: 40px; border-radius: 10px; display: inline-grid; place-items: center; font-family: var(--p2-mono, monospace); font-size: 12px; font-weight: 600; }
.p2-badge--lg { width: 56px; height: 56px; border-radius: 14px; font-size: 14px; }
.p2-box { display: flex; flex-direction: column; gap: 14px; padding: 16px; border-radius: 14px; background: var(--p2-side); border: 1px solid var(--p2-line); }
.p2-swatch { width: 44px; height: 36px; border: 0; border-radius: 8px; font: inherit; font-weight: 700; cursor: pointer; }
.p2-rewRow { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; padding: 10px 14px; border: 1px solid var(--p2-line); border-radius: 12px; }
.p2-rewRow.is-off { opacity: 0.6; }
.p2-lvl { flex: none; min-width: 52px; text-align: center; padding: 6px 8px; border-radius: 8px; background: var(--p2-side); font-weight: 700; font-size: 13px; border: 1px solid var(--p2-line); }
.p2-all { font: inherit; font-size: 13px; font-weight: 600; min-height: 36px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--p2-accent); background: #fff; color: var(--p2-accent); cursor: pointer; }
.p2-all--danger { border-color: var(--p2-input); color: var(--p2-danger); }
.p2-all:disabled { opacity: 0.55; cursor: not-allowed; }
.p2-opt { border: 1px solid var(--p2-line); border-radius: 12px; padding: 12px 14px 14px; margin: 0; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.p2-opt legend { padding: 0 6px; font-size: 14px; font-weight: 600; }
.p2-dlg { position: fixed; inset: 0; z-index: 50; width: 100%; height: 100%; margin: 0; padding: 16px; border: 0; background: rgba(26, 26, 26, 0.45); display: flex; align-items: center; justify-content: center; }
.p2-dlg-box { background: #fff; border-radius: 16px; padding: 24px; width: min(560px, 100%); max-height: 92vh; overflow: auto; display: flex; flex-direction: column; gap: 14px; color: var(--p2-text); }
</style>
