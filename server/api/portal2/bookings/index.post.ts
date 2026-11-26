// Portal 2.0 — staff creates a booking, for a member or a named customer.
// Enforces: valid date/time, free table, and max 1 active booking per member.
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'bookings', 'edit')

  const body = (await readBody(event)) ?? {}
  const tableId = String(body.tableId ?? '')
  const date = String(body.date ?? '')
  const startTime = String(body.startTime ?? '')
  const memberId = body.memberId ? String(body.memberId) : null
  const customerName = String(body.customerName ?? '').trim().slice(0, 120)
  const partySize = Number(body.partySize ?? 2)

  if (!/^[0-9a-f-]{36}$/i.test(tableId)) throw createError({ statusCode: 400, statusMessage: 'Välj ett bord' })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isPastIsoDate(date)) throw createError({ statusCode: 400, statusMessage: 'Välj ett datum som inte har passerat' })
  if (!getSlotsForDate(date).includes(startTime)) throw createError({ statusCode: 400, statusMessage: 'Starttiden finns inte den dagen' })
  if (!memberId && !customerName) throw createError({ statusCode: 400, statusMessage: 'Välj medlem eller ange kundnamn' })
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > 20) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt antal spelare' })

  const supabase = useSupabaseAdmin()

  const { data: table } = await supabase.from('tables').select('id, active').eq('id', tableId).maybeSingle()
  if (!table || !(table as any).active) throw createError({ statusCode: 400, statusMessage: 'Bordet finns inte längre' })

  let name = customerName
  if (memberId) {
    const { data: member } = await supabase.from('members').select('id, first_name, last_name').eq('id', memberId).maybeSingle()
    if (!member) throw createError({ statusCode: 400, statusMessage: 'Medlemmen hittades inte' })
    name = `${(member as any).first_name} ${(member as any).last_name}`.trim()

    const existing = await portal2ActiveBookingOf(memberId)
    if (existing) {
      throw createError({ statusCode: 409, statusMessage: `${name} har redan en aktiv bokning (${existing.booking_date} ${String(existing.start_time).slice(0, 5)}). Max 1 per medlem.` })
    }
  }

  const clash = await portal2FindClash(tableId, date, startTime, addHours(startTime, 1))
  if (clash) throw createError({ statusCode: 409, statusMessage: clash })

  const endTime = await portal2BookingEnd(tableId, date, startTime)

  const { data, error } = await supabase
    .from('bookings')
    .insert({
      table_id: tableId, booking_date: date, start_time: startTime, end_time: endTime, party_size: partySize, for_miniatures: false,
      customer_name: name, customer_phone: null, customer_email: user.email, notes: 'Personalbokning', member_id: memberId, status: 'confirmed'
    })
    .select('id')
    .single()

  if (error) {
    if ((error as any).code === '23505') throw createError({ statusCode: 409, statusMessage: 'Bordet blev precis bokat för den tiden.' })
    throw createError({ statusCode: 500, statusMessage: error.message })
  }

  setResponseStatus(event, 201)
  return { id: (data as any).id, endTime }
})
