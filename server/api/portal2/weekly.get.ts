// Portal 2.0 — weekly (recurring) events with their upcoming occurrences.
// Phase 1 reads what recurring_events stores today (name, weekday, times, tables,
// active). Game, max seats, price, validity window, publish lead time and
// skipped occurrences need new columns — see the proposed migration.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'bookings', 'view')

  const supabase = useSupabaseAdmin()
  const EXT = 'id, name, weekday, start_time, end_time, table_ids, active, game, max_seats, price_kr, valid_from, valid_to, publish_weeks_ahead'
  const BASE = 'id, name, weekday, start_time, end_time, table_ids, active'

  let recurring: any = await supabase.from('recurring_events').select(EXT).order('weekday').order('start_time')
  const migrated = !recurring.error
  // Before migration 0047 the extra columns don't exist — fall back to what is stored today.
  if (recurring.error && /game|max_seats|price_kr|valid_|publish_weeks/.test(recurring.error.message)) {
    recurring = await supabase.from('recurring_events').select(BASE).order('weekday').order('start_time')
  }
  const [tables, exceptions] = await Promise.all([
    supabase.from('tables').select('id, name, public_name, kind, capacity').eq('active', true).order('kind').order('name'),
    migrated ? supabase.from('recurring_event_exceptions').select('recurring_event_id, event_date, note').gte('event_date', getStockholmTodayIso()) : Promise.resolve({ data: [] as any[], error: null })
  ])

  if (recurring.error) throw createError({ statusCode: 500, statusMessage: recurring.error.message })
  if (tables.error) throw createError({ statusCode: 500, statusMessage: tables.error.message })
  if (exceptions.error) throw createError({ statusCode: 500, statusMessage: exceptions.error.message })

  return {
    today: getStockholmTodayIso(),
    migrated,
    exceptions: ((exceptions.data ?? []) as any[]).map((e) => ({ recurringId: e.recurring_event_id as string, date: e.event_date as string, note: (e.note ?? null) as string | null })),
    items: (recurring.data ?? []).map((r: any) => ({
      id: r.id,
      name: r.name,
      game: (r.game as string | null) || portal2GameFor(r.name),
      maxSeats: (r.max_seats ?? null) as number | null,
      priceKr: (r.price_kr ?? null) as number | null,
      validFrom: (r.valid_from ?? null) as string | null,
      validTo: (r.valid_to ?? null) as string | null,
      publishWeeksAhead: (r.publish_weeks_ahead ?? 2) as number,
      weekday: r.weekday as number,
      start: String(r.start_time).slice(0, 5),
      end: String(r.end_time).slice(0, 5),
      tableIds: (r.table_ids ?? []) as string[],
      active: Boolean(r.active)
    })),
    tables: (tables.data ?? [])
      .map((t: any) => {
        const name = String(t.public_name || t.name)
        return { id: t.id, name: /^\d+$/.test(name) ? `Bord ${name}` : name, kind: t.kind, capacity: t.capacity }
      })
      .sort((a: any, b: any) => (a.kind === b.kind ? 0 : a.kind === 'rum' ? 1 : -1) || a.name.localeCompare(b.name, 'sv', { numeric: true }))
  }
})
