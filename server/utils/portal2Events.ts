// Portal 2.0 — upcoming own events, combined from three sources:
//  - Shopify products tagged "event" (variants = occasions; paid orders = signups)
//  - one_off_events (table reservations for a single date)
//  - recurring_events (weekly events), shown for the coming days
// Signup counts come from one scan of recent paid orders, cached for 5 minutes.

export type PortalEvent = {
  key: string
  source: 'shopify' | 'oneoff' | 'weekly'
  productId: string | null
  variantId: string | null
  date: string
  time: string
  endTime: string | null
  title: string
  game: string
  tables: string[]
  priceKr: number | null
  booked: number | null
  max: number | null
  web: boolean
  draft: boolean
  shopifyUrl: string | null
  /** null = portal tracking unavailable (migration 0047 not run) or not applicable */
  portal: { required: boolean, registered: boolean, name: string | null } | null
  needsAction: boolean
}

const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december']

const GAMES: [RegExp, string][] = [
  [/riftbound|nexus|vendetta|radiance/i, 'Riftbound'],
  [/magic|mtg|commander|friday night magic|fnm/i, 'Magic'],
  [/pok[eé]mon/i, 'Pokémon'],
  [/one piece/i, 'One Piece'],
  [/cyberpunk|night city/i, 'Cyberpunk'],
  [/warhammer|kill team|40k/i, 'Warhammer'],
  [/sorcery/i, 'Sorcery'],
  [/moonstone/i, 'Moonstone'],
  [/lorcana/i, 'Lorcana'],
  [/brädspel/i, 'Brädspel']
]

export const portal2GameFor = (text: string) => GAMES.find(([re]) => re.test(text))?.[1] ?? ''

const stockholmParts = (iso: string) => {
  const d = new Date(iso)
  const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` }
}

// "Söndag 18 oktober, 11:00" → date/time in the given year; "Kl. 12:00 (reg 11:00)" → time only.
const parseOccasion = (title: string, fallbackYear: number, fallbackDate: string | null) => {
  const full = title.match(/(\d{1,2})\s+([a-zåäö]+)\W+(\d{1,2})[:.](\d{2})/i)
  if (full) {
    const month = MONTHS.findIndex((m) => full[2]!.toLowerCase().startsWith(m.slice(0, 3)))
    if (month >= 0) {
      return { date: `${fallbackYear}-${String(month + 1).padStart(2, '0')}-${full[1]!.padStart(2, '0')}`, time: `${full[3]!.padStart(2, '0')}:${full[4]}` }
    }
  }
  const timeOnly = title.match(/(\d{1,2})[:.](\d{2})/)
  if (timeOnly && fallbackDate) return { date: fallbackDate, time: `${timeOnly[1]!.padStart(2, '0')}:${timeOnly[2]}` }
  return null
}

let ticketCache: { counts: Map<string, number>, expiresAt: number } | null = null

/** Tickets sold per `${productId}|${variantId}` (paid orders from the last 150 days). */
export const portal2TicketCounts = async (fresh = false) => {
  if (!fresh && ticketCache && Date.now() < ticketCache.expiresAt) return ticketCache.counts

  const since = new Date(Date.now() - 150 * 86400000).toISOString().slice(0, 10)
  const counts = new Map<string, number>()
  let after: string | null = null

  for (let page = 0; page < 30; page++) {
    const data: any = await shopifyAdminGraphql(`#graphql
      query Portal2Tickets($after: String, $query: String!) {
        orders(first: 100, after: $after, query: $query, sortKey: CREATED_AT) {
          pageInfo { hasNextPage endCursor }
          nodes { cancelledAt lineItems(first: 20) { nodes { quantity variant { legacyResourceId } product { legacyResourceId tags } } } }
        }
      }
    `, { after, query: `financial_status:paid created_at:>=${since}` })

    for (const order of data.orders?.nodes ?? []) {
      if (order.cancelledAt) continue
      for (const li of order.lineItems.nodes) {
        if (!li.product?.tags?.includes('event')) continue
        const exact = `${li.product.legacyResourceId}|${li.variant?.legacyResourceId ?? '*'}`
        const any = `${li.product.legacyResourceId}|*`
        counts.set(exact, (counts.get(exact) ?? 0) + li.quantity)
        counts.set(any, (counts.get(any) ?? 0) + li.quantity)
      }
    }

    if (!data.orders?.pageInfo?.hasNextPage) break
    after = data.orders.pageInfo.endCursor
  }

  ticketCache = { counts, expiresAt: Date.now() + 5 * 60_000 }
  return counts
}

export const portal2UpcomingEvents = async (): Promise<PortalEvent[]> => {
  const today = getStockholmTodayIso()
  const supabase = useSupabaseAdmin()

  const [shop, tablesRes, oneOffRes, recurringRes, counts, statusRes] = await Promise.all([
    shopifyAdminGraphql(`#graphql
      query Portal2EventProducts {
        products(first: 100, sortKey: CREATED_AT, reverse: true, query: "tag:event") {
          nodes {
            legacyResourceId title status tags
            publishedOnPublication(publicationId: "gid://shopify/Publication/300425347399")
            dateAndTime: metafield(namespace: "custom", key: "date_and_time") { value }
            variants(first: 20) { nodes { legacyResourceId title inventoryQuantity price } }
          }
        }
      }
    `),
    supabase.from('tables').select('id, name, public_name'),
    supabase.from('one_off_events').select('id, name, event_date, start_time, end_time, table_ids').eq('active', true).gte('event_date', today),
    supabase.from('recurring_events').select('id, name, weekday, start_time, end_time, table_ids').eq('active', true),
    portal2TicketCounts(),
    supabase.from('event_status').select('event_key, portal_registered, portal_name')
  ])

  // Before migration 0047 the table doesn't exist — portal tracking is then simply off.
  const statusTracked = !statusRes.error
  const statusByKey = new Map(((statusRes.data ?? []) as any[]).map((r) => [r.event_key as string, r]))

  const tableName = new Map(((tablesRes.data ?? []) as any[]).map((t) => {
    const name = String(t.public_name || t.name)
    return [t.id as string, /^\d+$/.test(name) ? `Bord ${name}` : name] as const
  }))
  const events: PortalEvent[] = []

  for (const p of shop.products?.nodes ?? []) {
    if (p.status === 'ARCHIVED') continue

    const meta = p.dateAndTime?.value ? stockholmParts(p.dateAndTime.value) : null
    const variants: any[] = p.variants?.nodes ?? []
    const year = meta ? Number(meta.date.slice(0, 4)) : Number(today.slice(0, 4))
    const game = portal2GameFor(`${p.title} ${(p.tags ?? []).join(' ')}`)

    const occasions = variants.length > 1
      ? variants.map((v) => ({ v, when: parseOccasion(v.title, year, meta?.date ?? null) })).filter((o) => o.when)
      : [{ v: variants[0], when: meta }]

    for (const { v, when } of occasions as { v: any, when: { date: string, time: string } | null }[]) {
      if (!when || when.date < today) continue

      const booked = counts.get(`${p.legacyResourceId}|${v?.legacyResourceId ?? '*'}`) ?? 0
      const stock = Math.max(0, Number(v?.inventoryQuantity ?? 0))

      const key = `s:${p.legacyResourceId}:${v?.legacyResourceId ?? ''}`
      const row: any = statusByKey.get(key)
      const portal = statusTracked
        ? { required: row ? row.portal_name !== 'Ingen portal krävs' : true, registered: Boolean(row?.portal_registered), name: (row?.portal_name as string | null) ?? null }
        : null
      const web = p.status === 'ACTIVE' && Boolean(p.publishedOnPublication)

      events.push({
        key,
        source: 'shopify',
        productId: p.legacyResourceId,
        variantId: v?.legacyResourceId ?? null,
        date: when.date,
        time: when.time,
        endTime: null,
        title: p.title,
        game,
        tables: [],
        priceKr: v?.price ? Math.round(Number(v.price)) : null,
        booked,
        max: booked + stock,
        web,
        draft: p.status === 'DRAFT',
        shopifyUrl: portal2AdminUrl(`products/${p.legacyResourceId}`),
        portal,
        needsAction: p.status !== 'DRAFT' && (!web || Boolean(portal?.required && !portal.registered))
      })
    }
  }

  for (const o of (oneOffRes.data ?? []) as any[]) {
    events.push({
      key: `o:${o.id}`, source: 'oneoff', productId: null, variantId: null,
      date: o.event_date, time: String(o.start_time).slice(0, 5), endTime: String(o.end_time).slice(0, 5),
      title: o.name, game: portal2GameFor(o.name), tables: (o.table_ids ?? []).map((id: string) => tableName.get(id) ?? '?'),
      priceKr: null, booked: null, max: null, web: true, draft: false, shopifyUrl: null, portal: null, needsAction: false
    })
  }

  // Weekly events: the next 14 days, one row per occurrence.
  for (let i = 0; i < 14; i++) {
    const date = new Date(new Date(`${today}T12:00:00Z`).getTime() + i * 86400000).toISOString().slice(0, 10)
    for (const r of (recurringRes.data ?? []) as any[]) {
      if (r.weekday !== toRecurringWeekday(date)) continue
      events.push({
        key: `r:${r.id}:${date}`, source: 'weekly', productId: null, variantId: null,
        date, time: String(r.start_time).slice(0, 5), endTime: String(r.end_time).slice(0, 5),
        title: r.name, game: portal2GameFor(r.name), tables: (r.table_ids ?? []).map((id: string) => tableName.get(id) ?? '?'),
        priceKr: null, booked: null, max: null, web: true, draft: false, shopifyUrl: null, portal: null, needsAction: false
      })
    }
  }

  return events.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
}
