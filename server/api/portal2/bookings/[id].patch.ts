// Portal 2.0 — move or cancel a booking.
//   { status: 'cancelled' }                          → cancel
//   { date?, startTime?, tableId? }                  → move (checks the new slot is free)
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'bookings', 'edit')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt boknings-id' })

  const body = (await readBody(event)) ?? {}
  const supabase = useSupabaseAdmin()

  const { data: current, error } = await supabase.from('bookings').select('id, table_id, booking_date, start_time, end_time, status').eq('id', id).maybeSingle()
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })
  if (!current) throw createError({ statusCode: 404, statusMessage: 'Bokningen hittades inte' })
  if ((current as any).status === 'cancelled') throw createError({ statusCode: 409, statusMessage: 'Bokningen är redan avbokad' })

  if (body.status === 'cancelled') {
    const { error: cancelError } = await supabase.from('bookings').update({ status: 'cancelled' }).eq('id', id)
    if (cancelError) throw createError({ statusCode: 500, statusMessage: cancelError.message })
    return { ok: true, status: 'cancelled' }
  }

  const tableId = String(body.tableId ?? (current as any).table_id)
  const date = String(body.date ?? (current as any).booking_date)
  const startTime = String(body.startTime ?? String((current as any).start_time).slice(0, 5))

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isPastIsoDate(date)) throw createError({ statusCode: 400, statusMessage: 'Välj ett datum som inte har passerat' })
  if (!getSlotsForDate(date).includes(startTime)) throw createError({ statusCode: 400, statusMessage: 'Starttiden finns inte den dagen' })

  const clash = await portal2FindClash(tableId, date, startTime, addHours(startTime, 1), id)
  if (clash) throw createError({ statusCode: 409, statusMessage: clash })

  const endTime = await portal2BookingEnd(tableId, date, startTime, id)

  const { error: moveError } = await supabase.from('bookings').update({ table_id: tableId, booking_date: date, start_time: startTime, end_time: endTime }).eq('id', id)
  if (moveError) {
    if ((moveError as any).code === '23505') throw createError({ statusCode: 409, statusMessage: 'Bordet blev precis bokat för den tiden.' })
    throw createError({ statusCode: 500, statusMessage: moveError.message })
  }

  return { ok: true, endTime }
})
