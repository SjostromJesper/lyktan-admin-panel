// Portal 2.0 — card search for the buy-in valuation, with the Cardmarket
// trend price converted to kronor (NM) using the scan price settings.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'kortinkop', 'view')

  const q = String(getQuery(event).q ?? '').trim()
  if (q.length < 2) return { cards: [], factors: {} }

  const found = await $fetch<{ cards: { id: string, game: string, name: string, set_code: string, set_name: string, collector_number: string, image_url: string | null }[] }>(
    '/api/scan/cards/search', { query: { q }, headers: { cookie: getHeader(event, 'cookie') ?? '' } }
  )

  if (!found.cards.length) return { cards: [], factors: {} }

  const supabase = useSupabaseAdmin()
  const settings = await loadScanSettings(supabase)

  const { data: ids } = await supabase.from('tcg_cards').select('id, cardmarket_id').in('id', found.cards.map((c) => c.id))
  const cmId = new Map((ids ?? []).map((r: any) => [r.id, r.cardmarket_id as number | null]))
  const cmIds = [...cmId.values()].filter((v): v is number => v != null)

  const { data: prices } = cmIds.length
    ? await supabase.from('tcg_prices').select('cardmarket_id, trend').in('cardmarket_id', cmIds)
    : { data: [] as any[] }
  const trendOf = new Map((prices ?? []).map((p: any) => [p.cardmarket_id, p.trend == null ? null : Number(p.trend)]))

  return {
    factors: settings.condition_factors,
    cards: found.cards.map((c) => {
      const trend = trendOf.get(cmId.get(c.id) ?? -1) ?? null
      return {
        id: c.id,
        game: c.game,
        name: c.name,
        setName: c.set_name,
        setCode: c.set_code,
        number: c.collector_number,
        imageUrl: c.image_url,
        trendEur: trend,
        baseKr: trend == null ? null : Math.round(trend * settings.eur_sek)
      }
    })
  }
})
