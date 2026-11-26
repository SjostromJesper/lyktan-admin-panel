// Portal 2.0 — save a weekly event rule. Concrete occurrences that already exist as ticket events
// are updated only when nobody has signed up; the rest are reported back and left untouched
// until confirmed (re-send with confirmSold: true to update those as well).

export default defineEventHandler(async (event) => {
  await requireAccess(event, 'bookings', 'edit')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt id' })

  const body = (await readBody(event)) ?? {}
  const row = portal2ParseWeeklyBody(body)
  const supabase = useSupabaseAdmin()

  const { error } = await supabase.from('recurring_events').update(row).eq('id', id)
  if (error) throw createError({ statusCode: 500, statusMessage: /game|max_seats|price_kr|valid_|publish_weeks/.test(error.message) ? 'Kör migration 0047 i Supabase först' : error.message })

  const sync = await portal2SyncOccurrences(id, { confirmSold: body.confirmSold === true })
  return { ok: true, sync }
})
