// Portal 2.0 — month calendar for placing special events without clashing with anything else:
// our own events (Shopify tickets + one-off table events), the weekly events and table bookings.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'events', 'view')

  const month = String(getQuery(event).month ?? '')
  if (!/^\d{4}-\d{2}$/.test(month)) throw createError({ statusCode: 400, statusMessage: 'Ogiltig månad' })

  const [year, mon] = month.split('-').map(Number) as [number, number]
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate()
  const from = `${month}-01`
  const to = `${month}-${String(daysInMonth).padStart(2, '0')}`

  const supabase = useSupabaseAdmin()
  const [own, tablesRes, recurringRes, bookingsRes] = await Promise.all([
    portal2UpcomingEvents(),
    supabase.from('tables').select('id, name, public_name'),
    supabase.from('recurring_events').select('id, name, weekday, start_time, end_time, table_ids').eq('active', true),
    supabase.from('bookings').select('booking_date, start_time, end_time, table_id, status, created_at, customer_name').gte('booking_date', from).lte('booking_date', to).in('status', ['confirmed', 'pending'])
  ])

  const tableName = new Map(((tablesRes.data ?? []) as any[]).map((t) => {
    const name = String(t.public_name || t.name)
    return [t.id as string, /^\d+$/.test(name) ? `Bord ${name}` : name] as const
  }))

  type Item = { kind: 'special' | 'weekly' | 'booking', title: string, start: string, end: string | null, tables: string[], note?: string }
  const days: Record<string, Item[]> = {}
  const push = (date: string, item: Item) => { (days[date] ??= []).push(item) }

  // Own events (the upcoming helper also returns weekly rows for 14 days — the full month is built below instead).
  for (const e of own) {
    if (e.source === 'weekly' || e.date < from || e.date > to) continue
    push(e.date, { kind: 'special', title: e.title, start: e.time, end: e.endTime, tables: e.tables, note: e.draft ? 'Utkast' : undefined })
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`
    for (const r of (recurringRes.data ?? []) as any[]) {
      if (r.weekday !== toRecurringWeekday(date)) continue
      push(date, { kind: 'weekly', title: r.name, start: String(r.start_time).slice(0, 5), end: String(r.end_time).slice(0, 5), tables: (r.table_ids ?? []).map((id: string) => tableName.get(id) ?? '?') })
    }
  }

  const cutoff = Date.now() - PENDING_BOOKING_HOLD_MINUTES * 60_000
  for (const b of (bookingsRes.data ?? []) as any[]) {
    if (b.status === 'pending' && new Date(b.created_at).getTime() <= cutoff) continue
    push(b.booking_date, { kind: 'booking', title: b.customer_name || 'Bokning', start: String(b.start_time).slice(0, 5), end: String(b.end_time).slice(0, 5), tables: [tableName.get(b.table_id) ?? '?'] })
  }

  for (const list of Object.values(days)) list.sort((a, b) => a.start.localeCompare(b.start))

  return { month, today: getStockholmTodayIso(), days }
})
