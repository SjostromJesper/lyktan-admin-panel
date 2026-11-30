// Portal 2.0 — one week of table bookings and table-bound events, read-only.
// ?date=YYYY-MM-DD (any day; the week is Monday–Sunday around it).
// Sources: bookings (members and customers), recurring_events and one_off_events
// (both reserve tables), tables, members (expiry), opening hours (bookingSlots).
const isoDate = (d: Date) => d.toISOString().slice(0, 10)
const hours = (time: string) => {
  const [h, m] = String(time).slice(0, 5).split(':').map(Number)
  return (h ?? 0) + (m ?? 0) / 60
}

export default defineEventHandler(async (event) => {
  await requireAccess(event, 'bookings', 'view')

  const requested = String(getQuery(event).date ?? '')
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : getStockholmTodayIso()

  const anchorDate = new Date(`${anchor}T12:00:00Z`)
  const mondayOffset = (anchorDate.getUTCDay() + 6) % 7
  const monday = new Date(anchorDate.getTime() - mondayOffset * 86400000)
  const dates = Array.from({ length: 7 }, (_, i) => isoDate(new Date(monday.getTime() + i * 86400000)))

  const supabase = useSupabaseAdmin()

  const [tablesRes, bookingsRes, recurringRes, oneOffRes] = await Promise.all([
    supabase.from('tables').select('id, name, public_name, kind, capacity, active').eq('active', true).order('kind').order('name'),
    supabase
      .from('bookings')
      .select('id, table_id, booking_date, start_time, end_time, party_size, for_miniatures, customer_name, notes, status, created_at, member_id, members ( first_name, last_name, tier, expiry_date )')
      .gte('booking_date', dates[0]!)
      .lte('booking_date', dates[6]!)
      .in('status', ['confirmed', 'pending']),
    supabase.from('recurring_events').select('id, name, weekday, start_time, end_time, table_ids').eq('active', true),
    supabase.from('one_off_events').select('id, name, event_date, start_time, end_time, table_ids, is_block, note').eq('active', true).gte('event_date', dates[0]!).lte('event_date', dates[6]!)
  ])

  // Before migration 0047 the one_off_events table has no is_block/note columns.
  let oneOffRows: any[] = (oneOffRes.data ?? []) as any[]
  if (oneOffRes.error && /is_block|note/.test(oneOffRes.error.message)) {
    const retry = await supabase.from('one_off_events').select('id, name, event_date, start_time, end_time, table_ids').eq('active', true).gte('event_date', dates[0]!).lte('event_date', dates[6]!)
    if (retry.error) throw createError({ statusCode: 500, statusMessage: retry.error.message })
    oneOffRows = (retry.data ?? []) as any[]
  } else if (oneOffRes.error) {
    throw createError({ statusCode: 500, statusMessage: oneOffRes.error.message })
  }

  for (const res of [tablesRes, bookingsRes, recurringRes]) {
    if (res.error) throw createError({ statusCode: 500, statusMessage: res.error.message })
  }

  // null = the check-in columns don't exist yet (migration 0061), so nothing is said about check-ins.
  const checkins = await portal2CheckinTimes(supabase, ((bookingsRes.data ?? []) as any[]).filter((b) => b.member_id).map((b) => b.id))

  const today = getStockholmTodayIso()
  // A pending (unpaid) booking only holds its table for a short while.
  const pendingCutoff = Date.now() - PENDING_BOOKING_HOLD_MINUTES * 60_000

  const days = dates.map((date, index) => {
    const slots = getSlotsForDate(date)
    const closing = getClosingTimeForDate(date)
    const blocks: any[] = []

    for (const b of (bookingsRes.data ?? []) as any[]) {
      if (b.booking_date !== date) continue
      if (b.status === 'pending' && new Date(b.created_at ?? 0).getTime() < pendingCutoff && b.created_at) continue

      const member = b.members
      const expiry: string | null = member?.expiry_date ?? null
      blocks.push({
        id: `b:${b.id}`,
        bookingId: b.id,
        kind: member ? 'member' : 'customer',
        tableIds: [b.table_id],
        start: hours(b.start_time),
        end: hours(b.end_time),
        title: member ? `${member.first_name} ${member.last_name}`.trim() : b.customer_name,
        partySize: b.party_size,
        miniatures: Boolean(b.for_miniatures),
        notes: b.notes ?? null,
        // Member bookings are checked in by scanning the member's QR code.
        checkin: member && checkins && b.status === 'confirmed' ? { at: checkins.get(b.id) ?? null } : null,
        pending: b.status === 'pending',
        tier: member?.tier ?? null,
        daysLeft: expiry ? Math.ceil((new Date(`${expiry}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86400000) : null
      })
    }

    for (const r of (recurringRes.data ?? []) as any[]) {
      if (r.weekday !== index) continue
      blocks.push({ id: `r:${r.id}:${date}`, kind: 'event', eventKind: 'weekly', recurringId: r.id, tableIds: r.table_ids ?? [], start: hours(r.start_time), end: hours(r.end_time), title: r.name })
    }

    for (const o of oneOffRows) {
      if (o.event_date !== date) continue
      if (o.is_block) {
        blocks.push({ id: `k:${o.id}`, kind: 'block', blockId: o.id, tableIds: o.table_ids ?? [], start: hours(o.start_time), end: hours(o.end_time), title: 'Spärrat', notes: o.note ?? null })
      } else {
        blocks.push({ id: `o:${o.id}`, kind: 'event', eventKind: 'oneoff', oneOffId: o.id, tableIds: o.table_ids ?? [], start: hours(o.start_time), end: hours(o.end_time), title: o.name })
      }
    }

    return {
      date,
      open: slots.length ? Number(slots[0]!.slice(0, 2)) : null,
      close: closing ? Number(closing.slice(0, 2)) : null,
      blocks
    }
  })

  return {
    today,
    tables: (tablesRes.data ?? [])
      .map((t: any) => {
        const name = String(t.public_name || t.name)
        return { id: t.id, name: /^\d+$/.test(name) ? `Bord ${name}` : name, kind: t.kind, capacity: t.capacity }
      })
      .sort((a: any, b: any) => (a.kind === b.kind ? 0 : a.kind === 'rum' ? 1 : -1) || a.name.localeCompare(b.name, 'sv', { numeric: true })),
    days
  }
})
