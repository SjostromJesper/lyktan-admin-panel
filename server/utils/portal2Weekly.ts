// Portal 2.0 — weekly (recurring) event rules: input parsing, the concrete occurrences created from a
// rule (one Shopify ticket event per date) and keeping those in step when the rule changes.
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const WEEKDAYS = ['måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag', 'söndag']

export const portal2ParseWeeklyBody = (body: any) => {
  const name = String(body.name ?? '').trim()
  const weekday = Number(body.weekday)
  const start = String(body.start ?? '')
  const end = String(body.end ?? '')
  const tableIds: string[] = Array.isArray(body.tableIds) ? body.tableIds.map(String).filter((t) => /^[0-9a-f-]{36}$/i.test(t)) : []
  const weeks = Number(body.publishWeeksAhead ?? 2)
  const maxSeats = body.maxSeats === '' || body.maxSeats == null ? null : Number(body.maxSeats)
  const priceKr = body.priceKr === '' || body.priceKr == null ? null : Number(body.priceKr)
  const validFrom = body.validFrom ? String(body.validFrom) : null
  const validTo = body.validTo ? String(body.validTo) : null

  if (!name) throw createError({ statusCode: 400, statusMessage: 'Namn saknas' })
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) throw createError({ statusCode: 400, statusMessage: 'Välj veckodag' })
  if (!TIME.test(start) || !TIME.test(end) || end <= start) throw createError({ statusCode: 400, statusMessage: 'Ogiltiga tider (sluttid måste vara efter starttid)' })
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 8) throw createError({ statusCode: 400, statusMessage: 'Publicering 1–8 veckor i förväg' })
  if (maxSeats !== null && (!Number.isInteger(maxSeats) || maxSeats < 1 || maxSeats > 500)) throw createError({ statusCode: 400, statusMessage: 'Platser ska vara 1–500' })
  if (priceKr !== null && (!Number.isInteger(priceKr) || priceKr < 0)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt pris' })
  if ((validFrom && !DATE.test(validFrom)) || (validTo && !DATE.test(validTo)) || (validFrom && validTo && validTo < validFrom)) throw createError({ statusCode: 400, statusMessage: 'Ogiltig giltighetsperiod' })

  return {
    name, weekday, start_time: start, end_time: end, table_ids: tableIds, active: body.active !== false,
    game: String(body.game ?? '').trim() || null, max_seats: maxSeats, price_kr: priceKr, valid_from: validFrom, valid_to: validTo, publish_weeks_ahead: weeks
  }
}

type Rule = { id: string, name: string, weekday: number, start_time: string, end_time: string, active: boolean, game: string | null, max_seats: number | null, price_kr: number | null, valid_from: string | null, valid_to: string | null, publish_weeks_ahead: number }

const RULE_COLUMNS = 'id, name, weekday, start_time, end_time, active, game, max_seats, price_kr, valid_from, valid_to, publish_weeks_ahead'

const addDays = (iso: string, n: number) => new Date(new Date(`${iso}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10)

/** Dates inside the publish window on which a rule should have an occurrence. */
const wantedDates = (rule: Rule, today: string, excepted: Set<string>) => {
  if (!rule.active) return []
  const out: string[] = []
  for (let i = 0; i <= rule.publish_weeks_ahead * 7; i++) {
    const date = addDays(today, i)
    if (toRecurringWeekday(date) !== rule.weekday) continue
    if (rule.valid_from && date < rule.valid_from) continue
    if (rule.valid_to && date > rule.valid_to) continue
    if (excepted.has(date)) continue
    out.push(date)
  }
  return out
}

const ticketed = (rule: Rule) => rule.max_seats != null && rule.price_kr != null

const SELECT_MIGRATION_HINT = (message: string) => (/does not exist|recurring_event_occurrences|recurring_event_exceptions|schema cache/.test(message) ? 'Kör migration 0047 i Supabase först' : message)

/** Creates the missing occurrences for every active ticketed rule. Idempotent. */
export const portal2GenerateOccurrences = async () => {
  const supabase = useSupabaseAdmin()
  const today = getStockholmTodayIso()

  const { data: rules, error } = await supabase.from('recurring_events').select(RULE_COLUMNS).eq('active', true)
  if (error) throw createError({ statusCode: 500, statusMessage: SELECT_MIGRATION_HINT(error.message) })

  const [existing, exceptions] = await Promise.all([
    supabase.from('recurring_event_occurrences').select('recurring_event_id, event_date').gte('event_date', today),
    supabase.from('recurring_event_exceptions').select('recurring_event_id, event_date').gte('event_date', today)
  ])
  for (const res of [existing, exceptions]) if (res.error) throw createError({ statusCode: 500, statusMessage: SELECT_MIGRATION_HINT(res.error.message) })

  const have = new Set(((existing.data ?? []) as any[]).map((o) => `${o.recurring_event_id}|${o.event_date}`))
  const skip = new Map<string, Set<string>>()
  for (const e of (exceptions.data ?? []) as any[]) skip.set(e.recurring_event_id, (skip.get(e.recurring_event_id) ?? new Set()).add(e.event_date))

  const created: { rule: string, date: string, productId: string }[] = []
  const problems: string[] = []

  for (const rule of (rules ?? []) as Rule[]) {
    if (!ticketed(rule)) continue
    for (const date of wantedDates(rule, today, skip.get(rule.id) ?? new Set())) {
      if (have.has(`${rule.id}|${date}`)) continue
      try {
        const product = await portal2CreateEventProduct({
          title: rule.name,
          description: `${rule.name} – varje ${WEEKDAYS[rule.weekday]} kl ${String(rule.start_time).slice(0, 5)}.`,
          date, time: String(rule.start_time).slice(0, 5), priceKr: rule.price_kr!, seats: rule.max_seats!, publish: true
        })
        const { error: insertError } = await supabase.from('recurring_event_occurrences').insert({ recurring_event_id: rule.id, event_date: date, shopify_product_id: product.productId })
        if (insertError) problems.push(`${rule.name} ${date}: ${insertError.message}`)
        created.push({ rule: rule.name, date, productId: product.productId })
        if (product.warnings.length) problems.push(`${rule.name} ${date}: ${product.warnings.join(' ')}`)
      } catch (err: any) {
        problems.push(`${rule.name} ${date}: ${err?.statusMessage || err?.message}`)
      }
    }
  }

  return { created, problems }
}

/**
 * After a rule changed (or an occurrence was cancelled/restored): bring the already created
 * occurrences in step. Occurrences with signups are never changed silently.
 */
export const portal2SyncOccurrences = async (ruleId: string, opts: { confirmSold: boolean, deleting?: boolean }) => {
  const supabase = useSupabaseAdmin()
  const today = getStockholmTodayIso()

  const result = { updated: [] as string[], removed: [] as string[], cancelBlocked: [] as string[], changeBlocked: [] as string[], created: [] as string[] }

  const { data: rule, error } = await supabase.from('recurring_events').select(RULE_COLUMNS).eq('id', ruleId).maybeSingle()
  if (error) throw createError({ statusCode: 500, statusMessage: SELECT_MIGRATION_HINT(error.message) })
  if (!rule) return result

  const [occ, exc] = await Promise.all([
    supabase.from('recurring_event_occurrences').select('event_date, shopify_product_id').eq('recurring_event_id', ruleId).gte('event_date', today),
    supabase.from('recurring_event_exceptions').select('event_date').eq('recurring_event_id', ruleId).gte('event_date', today)
  ])
  for (const res of [occ, exc]) if (res.error) throw createError({ statusCode: 500, statusMessage: SELECT_MIGRATION_HINT(res.error.message) })

  const excepted = new Set(((exc.data ?? []) as any[]).map((e) => e.event_date as string))
  const wanted = new Set(opts.deleting ? [] : wantedDates(rule as Rule, today, excepted))
  const counts = await portal2TicketCounts(true)

  for (const o of (occ.data ?? []) as { event_date: string, shopify_product_id: string }[]) {
    const gid = `gid://shopify/Product/${o.shopify_product_id}`
    const sold = counts.get(`${o.shopify_product_id}|*`) ?? 0
    const stillWanted = wanted.has(o.event_date)

    if (!stillWanted) {
      if (sold > 0 && !opts.confirmSold) {
        result.cancelBlocked.push(o.event_date)
        continue
      }
      // Off the site (draft) and forget the link so a restored date can be created again.
      await shopifyAdminGraphql(`#graphql
        mutation Portal2OccOff($input: ProductUpdateInput!) { productUpdate(product: $input) { userErrors { message } } }
      `, { input: { id: gid, status: 'DRAFT' } })
      await supabase.from('recurring_event_occurrences').delete().eq('recurring_event_id', ruleId).eq('event_date', o.event_date)
      result.removed.push(o.event_date)
      continue
    }

    if (!ticketed(rule as Rule)) continue
    if (sold > 0 && !opts.confirmSold) {
      result.changeBlocked.push(o.event_date)
      continue
    }

    const current = await shopifyAdminGraphql(`#graphql
      query Portal2OccCurrent($id: ID!) { product(id: $id) { title variants(first: 1) { nodes { id price inventoryQuantity inventoryItem { id } } } } }
    `, { id: gid })
    const variant = current.product?.variants?.nodes?.[0]
    if (!variant) continue

    await shopifyAdminGraphql(`#graphql
      mutation Portal2OccUpdate($input: ProductUpdateInput!) { productUpdate(product: $input) { userErrors { message } } }
    `, { input: { id: gid, title: (rule as Rule).name } })
    await shopifyAdminGraphql(`#graphql
      mutation Portal2OccDate($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { message } } }
    `, { m: [{ ownerId: gid, namespace: 'custom', key: 'date_and_time', type: 'date_time', value: portal2StockholmToIso(o.event_date, String((rule as Rule).start_time).slice(0, 5)) }] })
    await shopifyAdminGraphql(`#graphql
      mutation Portal2OccPrice($productId: ID!, $variants: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { message } } }
    `, { productId: gid, variants: [{ id: variant.id, price: (rule as Rule).price_kr!.toFixed(2) }] })

    const wantedStock = (rule as Rule).max_seats! - sold
    const delta = wantedStock - Number(variant.inventoryQuantity ?? 0)
    if (delta !== 0) await portal2AdjustStock(variant.inventoryItem.id, delta).catch(() => {})
    result.updated.push(o.event_date)
  }

  return result
}
