// Checkar in en medlems bokning. Kräver medlemmens QR-kod, så att det bara går efter en skanning.
export default defineEventHandler(async (event) => {
  const admin = await requireAccess(event, 'members', 'view')

  const body = await readBody<{ token?: string, bookingId?: string }>(event)
  const token = String(body?.token || '').trim()
  const bookingId = String(body?.bookingId || '')
  if (!token || !/^[0-9a-f-]{36}$/i.test(bookingId)) throw createError({ statusCode: 400, statusMessage: 'Skanna medlemmens QR-kod igen' })

  const supabase = useSupabaseAdmin()

  const { data: member, error: memberError } = await supabase.from('members').select('id, email').eq('qr_token', token).maybeSingle()
  if (memberError) throw createError({ statusCode: 500, statusMessage: memberError.message })
  if (!member) throw createError({ statusCode: 404, statusMessage: 'Okänd QR-kod' })

  const bookings = await portal2TodayBookings(supabase, member as any)
  if (bookings === null) throw createError({ statusCode: 500, statusMessage: 'Kör migration 0061 i Supabase först' })
  if (!bookings.some((b) => b.id === bookingId && !b.checkedInAt)) {
    throw createError({ statusCode: 409, statusMessage: 'Bokningen är redan incheckad eller gäller inte längre' })
  }

  // Villkoren i samma uppdatering så att två samtidiga skanningar inte båda går igenom. Bokningen kopplas
  // till medlemmen, så att besöket syns i speltiden.
  const { data, error } = await supabase
    .from('bookings')
    .update({ checked_in_at: new Date().toISOString(), checked_in_by: admin.email, member_id: (member as any).id })
    .eq('id', bookingId)
    .eq('booking_date', getStockholmTodayIso())
    .eq('status', 'confirmed')
    .is('checked_in_at', null)
    .select('id')

  if (error) {
    throw createError({ statusCode: 500, statusMessage: /checked_in/.test(error.message) ? 'Kör migration 0061 i Supabase först' : error.message })
  }
  if (!data?.length) throw createError({ statusCode: 409, statusMessage: 'Bokningen är redan incheckad eller gäller inte längre' })

  return { ok: true }
})
