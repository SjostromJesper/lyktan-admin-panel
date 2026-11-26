// Portal 2.0 — shared rules for staff booking actions (create, move, block).

const toMin = (t: string) => {
  const [h, m] = String(t).slice(0, 5).split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}
const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) => toMin(aStart) < toMin(bEnd) && toMin(bStart) < toMin(aEnd)

/**
 * What already occupies this table on this date: other bookings (an unpaid one only
 * holds the table briefly), weekly events and one-off events/blocks. Returns every
 * occupied span so callers can both detect a clash and cap a booking's end time.
 */
export const portal2TableSpans = async (tableId: string, date: string, ignoreBookingId?: string) => {
  const supabase = useSupabaseAdmin()
  const pendingCutoff = Date.now() - PENDING_BOOKING_HOLD_MINUTES * 60_000

  const [bookings, recurring, oneOff] = await Promise.all([
    supabase.from('bookings').select('id, start_time, end_time, status, created_at').eq('table_id', tableId).eq('booking_date', date).in('status', ['confirmed', 'pending']),
    supabase.from('recurring_events').select('name, start_time, end_time, table_ids').eq('active', true).eq('weekday', toRecurringWeekday(date)),
    supabase.from('one_off_events').select('name, start_time, end_time, table_ids').eq('active', true).eq('event_date', date)
  ])

  for (const res of [bookings, recurring, oneOff]) {
    if (res.error) throw createError({ statusCode: 500, statusMessage: res.error.message })
  }

  const spans: { start: string, end: string, label: string }[] = []

  for (const b of (bookings.data ?? []) as any[]) {
    if (b.id === ignoreBookingId) continue
    if (b.status === 'pending' && new Date(b.created_at).getTime() < pendingCutoff) continue
    spans.push({ start: String(b.start_time).slice(0, 5), end: String(b.end_time).slice(0, 5), label: 'en annan bokning' })
  }

  for (const e of [...((recurring.data ?? []) as any[]), ...((oneOff.data ?? []) as any[])]) {
    if ((e.table_ids as string[]).includes(tableId)) spans.push({ start: String(e.start_time).slice(0, 5), end: String(e.end_time).slice(0, 5), label: e.name as string })
  }

  return spans
}

/** Clash message for [start, end) on a table, or null when it is free. */
export const portal2FindClash = async (tableId: string, date: string, start: string, end: string, ignoreBookingId?: string) => {
  const spans = await portal2TableSpans(tableId, date, ignoreBookingId)
  const hit = spans.find((s) => overlaps(start, end, s.start, s.end))
  return hit ? `Bordet är upptaget av ${hit.label} ${hit.start}–${hit.end}.` : null
}

/** End time for a new booking: up to 4 h, capped by closing time and the next thing on the table. */
export const portal2BookingEnd = async (tableId: string, date: string, start: string, ignoreBookingId?: string) => {
  const spans = await portal2TableSpans(tableId, date, ignoreBookingId)
  const closing = getClosingTimeForDate(date)
  const nextStarts = [...spans.map((s) => s.start), ...(closing ? [closing] : [])].filter((t) => t > start)
  const maxEnd = addHours(start, BOOKING_MAX_DURATION_HOURS)
  return nextStarts.length ? [maxEnd, ...nextStarts].sort()[0]! : maxEnd
}

/**
 * Rule: a member has at most ONE active booking (confirmed or pending, today or later).
 * Returns the existing booking if the member already has one (ignoring `ignoreBookingId`).
 */
export const portal2ActiveBookingOf = async (memberId: string, ignoreBookingId?: string) => {
  const { data, error } = await useSupabaseAdmin()
    .from('bookings')
    .select('id, booking_date, start_time')
    .eq('member_id', memberId)
    .in('status', ['confirmed', 'pending'])
    .gte('booking_date', getStockholmTodayIso())
    .order('booking_date', { ascending: true })

  if (error) throw createError({ statusCode: 500, statusMessage: error.message })
  return ((data ?? []) as any[]).find((b) => b.id !== ignoreBookingId) ?? null
}
