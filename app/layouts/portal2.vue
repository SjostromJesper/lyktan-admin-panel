<script setup lang="ts">
// Portal 2.0 shell. All styling is namespaced under .p2 / .p2-* so nothing
// leaks into (or from) the old admin panel's Tailwind theme.
const route = useRoute()
const { canViewWebshopOrders, canViewProducts, canViewScan, canViewKortinkop, canViewBookings, canViewEvents, canViewMembers, isSuperAdmin } = usePermissions()

const bare = computed(() => route.meta.p2Bare === true)

const { data: ordersData } = await useFetch<{ orders: { shipped: boolean }[] }>('/api/portal2/orders', {
  key: 'p2-orders',
  immediate: canViewWebshopOrders.value && !bare.value
})
const { data: pickData } = await useFetch<{ orders: unknown[] }>('/api/portal2/pick', {
  key: 'p2-pick',
  immediate: canViewScan.value && !bare.value
})
const pendingCount = computed(() => pickData.value?.orders?.length ?? 0)

// Events that still need publishing (client-only so SSR and hydration agree).
const { data: eventsData } = useFetch<{ events: { needsAction: boolean }[] }>('/api/portal2/events', {
  key: 'p2-events',
  server: false,
  lazy: true,
  immediate: canViewEvents.value && !bare.value
})
const eventsNeedAction = computed(() => (eventsData.value?.events ?? []).filter((e) => e.needsAction).length)

const toPack = computed(() => (ordersData.value?.orders ?? []).filter((o) => !o.shipped).length)
</script>

<template>
  <div class="p2">
    <div v-if="bare" class="p2-bare">
      <slot />
    </div>

    <div v-else class="p2-shell">
      <nav class="p2-nav" aria-label="Huvudmeny">
        <div class="p2-brand">
          <span class="p2-brand-mark" aria-hidden="true" />
          <div class="p2-brand-text">
            <span class="p2-brand-name">Lyktan Admin</span>
            <span class="p2-mono p2-brand-sub">webshop</span>
          </div>
        </div>

        <div class="p2-nav-group">
          <NuxtLink to="/portal-2" class="p2-nav-link" exact-active-class="is-active">
            Idag
            <span v-if="route.path === '/portal-2'" class="p2-dot" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink v-if="canViewWebshopOrders" to="/portal-2/ordrar" class="p2-nav-link" active-class="is-active">
            Ordrar
            <span v-if="toPack" class="p2-count">{{ toPack }}</span>
          </NuxtLink>
          <NuxtLink v-if="canViewProducts" to="/portal-2/produkter" class="p2-nav-link" active-class="is-active">Produkter</NuxtLink>
          <NuxtLink to="/portal-2#lager" class="p2-nav-link">Lager</NuxtLink>
        </div>

        <div v-if="canViewBookings || canViewEvents || canViewProducts" class="p2-nav-group">
          <span class="p2-mono p2-nav-label">Butik</span>
          <NuxtLink v-if="canViewBookings" to="/portal-2/bokningar" class="p2-nav-link" active-class="is-active">Bordsbokningar</NuxtLink>
          <NuxtLink v-if="canViewBookings" to="/portal-2/speltid" class="p2-nav-link" active-class="is-active">Speltid</NuxtLink>
          <NuxtLink v-if="canViewEvents" to="/portal-2/event" class="p2-nav-link" exact-active-class="is-active">
            Event
            <span v-if="eventsNeedAction" class="p2-count">{{ eventsNeedAction }}</span>
          </NuxtLink>
          <NuxtLink v-if="canViewEvents" to="/portal-2/event/veckoevent" class="p2-nav-link p2-nav-sub" active-class="is-active">Veckoevent</NuxtLink>
          <NuxtLink v-if="canViewProducts" to="/portal-2/listor" class="p2-nav-link" active-class="is-active">Listor</NuxtLink>
        </div>

        <div v-if="canViewMembers" class="p2-nav-group">
          <span class="p2-mono p2-nav-label">Konton</span>
          <NuxtLink to="/portal-2/konton/medlemmar" class="p2-nav-link" active-class="is-active">Medlemmar</NuxtLink>
          <NuxtLink to="/portal-2/konton/eventxp" class="p2-nav-link" active-class="is-active">Event-XP</NuxtLink>
          <NuxtLink to="/portal-2/konton/qr-xp" class="p2-nav-link" active-class="is-active">QR-kod för XP</NuxtLink>
          <NuxtLink to="/portal-2/konton/achievements" class="p2-nav-link" active-class="is-active">Achievements</NuxtLink>
          <NuxtLink to="/portal-2/konton/spel" class="p2-nav-link" active-class="is-active">Spel &amp; belöningar</NuxtLink>
          <NuxtLink to="/portal-2/konton/kassakop" class="p2-nav-link" active-class="is-active">Registrera kassaköp</NuxtLink>
        </div>

        <div v-if="canViewScan || canViewKortinkop" class="p2-nav-group">
          <span class="p2-mono p2-nav-label">Singlar</span>
          <NuxtLink v-if="canViewScan" to="/portal-2/singlar" class="p2-nav-link" active-class="is-active">Skanna in</NuxtLink>
          <NuxtLink v-if="canViewScan" to="/portal-2/plocka" class="p2-nav-link" active-class="is-active">
            Plocka
            <span v-if="pendingCount" class="p2-count">{{ pendingCount }}</span>
          </NuxtLink>
          <NuxtLink v-if="canViewScan" to="/portal-2/etiketter" class="p2-nav-link" active-class="is-active">Etiketter</NuxtLink>
          <NuxtLink v-if="canViewKortinkop" to="/portal-2/kortinkop" class="p2-nav-link" active-class="is-active">Kortinköp</NuxtLink>
        </div>

        <div v-if="isSuperAdmin" class="p2-nav-group">
          <span class="p2-mono p2-nav-label">Test</span>
          <NuxtLink to="/portal-2/membership-test" class="p2-nav-link" active-class="is-active">
            MEMBERSHIP
            <span class="p2-testchip">TEST</span>
          </NuxtLink>
        </div>

        <div class="p2-nav-foot">
          <NuxtLink to="/" class="p2-btn p2-btn--sm p2-nav-old">← Till gamla portalen</NuxtLink>
          <span>Allt annat finns kvar i Shopify.</span>
          <a href="https://admin.shopify.com" target="_blank" rel="noopener">Öppna Shopify-admin</a>
        </div>
      </nav>

      <main class="p2-main">
        <slot />
      </main>
    </div>
  </div>
</template>

<style>
.p2 {
  --p2-bg: #ffffff;
  --p2-side: #faf9f7;
  --p2-line: #ebe8e3;
  --p2-line-soft: #f1eee9;
  --p2-input: #d9d5ce;
  --p2-text: #1a1a1a;
  --p2-mute: #66625c;
  --p2-accent: #c43c00;
  --p2-accent-hover: #9a2f00;
  --p2-brand: #fe4d01;
  --p2-ok: #1f6b3a;
  --p2-ok-bg: #eef6f0;
  --p2-ok-line: #b9dcc5;
  --p2-warn: #9a2f00;
  --p2-warn-bg: #fdeee6;
  --p2-danger: #b42318;
  --p2-chip: #f4f2ee;
  --p2-chip-text: #3d3a35;
  --p2-mono: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;

  font-family: 'Familjen Grotesk', system-ui, sans-serif;
  font-size: 15px;
  line-height: 1.45;
  color: var(--p2-text);
  background: var(--p2-bg);
  color-scheme: light;
  min-height: 100vh;
}
.p2 *, .p2 *::before, .p2 *::after { box-sizing: border-box; }
.p2 a { color: var(--p2-accent); }
.p2 a:hover { color: var(--p2-accent-hover); }
.p2 h1, .p2 h2, .p2 h3, .p2 p { margin: 0; }
.p2 :focus-visible { outline: 2px solid var(--p2-accent); outline-offset: 2px; }

/* Shell */
.p2-shell { display: flex; flex-wrap: wrap; min-height: 100vh; }
.p2-bare { min-height: 100vh; background: var(--p2-side); display: flex; justify-content: center; }
.p2-nav {
  flex: 1 1 220px; max-width: 260px; padding: 28px 20px; background: var(--p2-side);
  border-right: 1px solid var(--p2-line); display: flex; flex-direction: column; gap: 28px;
}
.p2-main { flex: 999 1 560px; min-width: 0; padding: 32px 40px 48px; display: flex; flex-direction: column; gap: 24px; }
.p2-brand { display: flex; align-items: center; gap: 10px; }
.p2-brand-mark { width: 28px; height: 28px; border-radius: 8px; background: var(--p2-brand); display: inline-block; }
.p2-brand-text { display: flex; flex-direction: column; }
.p2-brand-name { font-weight: 700; font-size: 17px; line-height: 1.1; }
.p2-brand-sub { font-size: 11px; color: var(--p2-mute); }
.p2-nav-group { display: flex; flex-direction: column; gap: 4px; }
.p2-nav-label { font-size: 11px; color: var(--p2-mute); letter-spacing: 0.08em; text-transform: uppercase; padding: 0 14px 4px; }
.p2 a.p2-nav-link {
  display: flex; align-items: center; justify-content: space-between; min-height: 44px; padding: 0 14px;
  border-radius: 10px; border: 1px solid transparent; color: var(--p2-text); text-decoration: none; font-size: 15px;
}
.p2 a.p2-nav-link:hover { background: #ffffff; }
.p2 a.p2-nav-link.is-active { background: #ffffff; border-color: var(--p2-line); font-weight: 600; }
.p2 a.p2-nav-sub { padding-left: 28px; }
.p2-testchip { font-family: var(--p2-mono); font-size: 11px; font-weight: 600; letter-spacing: 0.06em; background: #fde68a; color: #78350f; border-radius: 6px; padding: 1px 7px; }
.p2-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--p2-brand); }
.p2-count { font-family: var(--p2-mono); font-size: 12px; background: var(--p2-accent); color: #fff; border-radius: 999px; padding: 1px 8px; }
.p2-nav-foot { margin-top: auto; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; font-size: 13px; color: var(--p2-mute); }
.p2-nav-foot a { font-size: 13px; }

@media (max-width: 820px) {
  .p2-nav { max-width: none; flex-basis: 100%; border-right: 0; border-bottom: 1px solid var(--p2-line); padding: 16px; gap: 14px; }
  .p2-nav-group { flex-direction: row; flex-wrap: wrap; }
  .p2-nav-label { width: 100%; padding-bottom: 0; }
  .p2-nav-foot { margin-top: 0; flex-direction: row; flex-wrap: wrap; align-items: center; }
  .p2-main { padding: 20px 16px 40px; }
}

/* Shared building blocks */
.p2-mono { font-family: var(--p2-mono); font-variant-numeric: tabular-nums; }
.p2-mute { color: var(--p2-mute); }
.p2-note { font-size: 13px; color: var(--p2-mute); }
.p2-eyebrow { font-family: var(--p2-mono); font-size: 13px; color: var(--p2-mute); }
.p2-h1 { font-size: 36px; font-weight: 600; letter-spacing: -0.02em; line-height: 1.15; }
.p2-h2 { font-size: 19px; font-weight: 600; }
.p2-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px; }
.p2-head-text { display: flex; flex-direction: column; gap: 4px; }
.p2-split { display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start; }
.p2-stack { display: flex; flex-direction: column; gap: 20px; min-width: 0; }

.p2-card { border: 1px solid var(--p2-line); border-radius: 16px; overflow: hidden; background: #fff; min-width: 0; }
.p2-card--pad { padding: 22px 24px; display: flex; flex-direction: column; gap: 16px; overflow: visible; }
.p2-card-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 18px 22px; border-bottom: 1px solid var(--p2-line); }
.p2-card-foot { padding: 14px 22px; font-size: 13px; color: var(--p2-mute); }
.p2-empty { padding: 28px 22px; color: var(--p2-mute); font-size: 15px; }

.p2-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 48px; padding: 0 18px;
  border-radius: 12px; border: 1px solid var(--p2-line); background: #fff; color: var(--p2-text);
  font: inherit; font-size: 15px; cursor: pointer; text-decoration: none;
}
.p2 a.p2-btn { color: var(--p2-text); }
.p2-btn--sm { min-height: 44px; border-radius: 10px; padding: 0 14px; font-size: 14px; }
.p2-btn--primary, .p2 a.p2-btn--primary { border: 0; background: var(--p2-accent); color: #fff; font-weight: 600; }
.p2-btn--primary:hover:not(:disabled), .p2 a.p2-btn--primary:hover { background: var(--p2-accent-hover); color: #fff; }
.p2-btn--outline, .p2 a.p2-btn--outline { border-color: var(--p2-accent); color: var(--p2-accent); font-weight: 600; }
.p2-btn--outline:hover:not(:disabled) { background: var(--p2-warn-bg); }
.p2-btn--pill { border-radius: 999px; padding: 0 20px; }
.p2-btn--done { background: var(--p2-ok-bg); border-color: var(--p2-ok-line); color: var(--p2-ok); font-weight: 600; }
.p2-btn--ok { border: 0; background: var(--p2-ok); color: #fff; font-weight: 600; }
.p2-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.p2-btn--step { width: 44px; padding: 0; font-size: 18px; border-radius: 10px; }

.p2-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.p2-label { font-size: 14px; font-weight: 600; }
.p2-input {
  font: inherit; font-size: 16px; min-height: 48px; padding: 0 14px; border: 1px solid var(--p2-input);
  border-radius: 10px; background: #fff; color: var(--p2-text); width: 100%;
}
.p2-input--mono { font-family: var(--p2-mono); }
textarea.p2-input { padding: 12px 14px; line-height: 1.5; resize: vertical; min-height: 0; }

.p2-chip { display: inline-block; font-size: 12px; padding: 3px 10px; border-radius: 999px; background: var(--p2-chip); color: var(--p2-chip-text); font-weight: 500; white-space: nowrap; }
.p2-chip--ok { background: var(--p2-ok-bg); color: var(--p2-ok); }
.p2-chip--warn { background: var(--p2-warn-bg); color: var(--p2-warn); }

.p2-seg { display: inline-flex; gap: 6px; padding: 4px; background: var(--p2-chip); border-radius: 12px; }
.p2-seg button { font: inherit; font-size: 14px; min-height: 40px; padding: 0 16px; border-radius: 9px; border: 0; background: transparent; color: var(--p2-text); cursor: pointer; }
.p2-seg button[aria-pressed='true'] { background: #fff; font-weight: 600; }
.p2-seg--sm { padding: 3px; gap: 4px; border-radius: 10px; }
.p2-seg--sm button { min-height: 34px; padding: 0 10px; font-size: 13px; border-radius: 8px; }

.p2-banner { padding: 12px 16px; border-radius: 12px; background: var(--p2-side); border: 1px solid var(--p2-line); font-size: 14px; color: var(--p2-chip-text); }
.p2-banner--error { background: var(--p2-warn-bg); border-color: transparent; color: var(--p2-warn); }

.p2-table-scroll { overflow-x: auto; }

@media print {
  .p2-nav, .p2-noprint { display: none !important; }
  .p2-main { padding: 0 !important; }
  .p2 { min-height: 0; }
}
</style>
