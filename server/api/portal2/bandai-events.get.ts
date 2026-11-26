// Portal 2.0 — the saved (pasted) One Piece events, limited to upcoming days within three months.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'events', 'view')

  const today = getStockholmTodayIso()
  const end = new Date(new Date(`${today}T12:00:00Z`).setUTCMonth(new Date(`${today}T12:00:00Z`).getUTCMonth() + 3)).toISOString().slice(0, 10)

  const { data, error } = await useSupabaseAdmin().from('portal2_snapshots').select('data, updated_by, updated_at').eq('key', 'bandai_events').maybeSingle()
  const migrated = !error || !/portal2_snapshots|does not exist|schema cache/.test(error.message)
  if (error && migrated) throw createError({ statusCode: 500, statusMessage: error.message })

  const saved = (data as any)?.data as { events: BandaiEvent[] } | undefined
  const bandaiEvents = (saved?.events ?? []).filter((e) => e.date >= today && e.date <= end)

  // Our own One Piece events on the site (ticketed or one-off) that are NOT in Bandai TCG+ yet:
  // they clash like any other event, and they are the ones still waiting for portal registration.
  let missingInBandai: { key: string, date: string, time: string, title: string, source: string, web: boolean, shopifyUrl: string | null }[] = []
  try {
    const bandaiOwnDays = new Set(bandaiEvents.filter((e) => e.own && !e.canceled).map((e) => e.date))
    missingInBandai = (await portal2UpcomingEvents())
      .filter((e) => e.game === 'One Piece' && e.source !== 'weekly' && !e.draft && e.date <= end && !bandaiOwnDays.has(e.date))
      .map((e) => ({ key: e.key, date: e.date, time: e.time, title: e.title, source: e.source, web: e.web, shopifyUrl: e.shopifyUrl }))
  } catch {
    missingInBandai = []
  }

  return {
    migrated,
    today,
    shops: PORTAL2_BANDAI_SHOPS.map((s) => ({ id: s.id, name: s.name, own: s.own })),
    links: portal2BandaiLinks(today),
    events: bandaiEvents,
    missingInBandai,
    importedAt: (data as any)?.updated_at ?? null,
    importedBy: (data as any)?.updated_by ?? null
  }
})
