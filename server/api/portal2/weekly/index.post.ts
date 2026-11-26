// Portal 2.0 — create a weekly event rule. Needs migration 0047 for the extra fields.

export default defineEventHandler(async (event) => {
  await requireAccess(event, 'bookings', 'edit')

  const row = portal2ParseWeeklyBody((await readBody(event)) ?? {})
  const { data, error } = await useSupabaseAdmin().from('recurring_events').insert(row).select('id').single()
  if (error) throw createError({ statusCode: 500, statusMessage: /game|max_seats|price_kr|valid_|publish_weeks/.test(error.message) ? 'Kör migration 0047 i Supabase först' : error.message })

  setResponseStatus(event, 201)
  return { id: (data as any).id }
})
