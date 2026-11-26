// Portal 2.0 — block a table for a time span (stored as a one_off_events row with is_block,
// so the storefront's availability closes it too; the public label is just "Spärrat").
// Needs migration 0047 (is_block / note / created_by).
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'bookings', 'edit')

  const body = (await readBody(event)) ?? {}
  const tableIds: string[] = Array.isArray(body.tableIds) ? body.tableIds.map(String).filter((t) => /^[0-9a-f-]{36}$/i.test(t)) : []
  const date = String(body.date ?? '')
  const start = String(body.start ?? '')
  const end = String(body.end ?? '')
  const note = String(body.note ?? '').trim().slice(0, 200)

  if (!tableIds.length) throw createError({ statusCode: 400, statusMessage: 'Välj minst ett bord' })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isPastIsoDate(date)) throw createError({ statusCode: 400, statusMessage: 'Välj ett datum som inte har passerat' })
  if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end) || end <= start) throw createError({ statusCode: 400, statusMessage: 'Ogiltig tid' })

  for (const tableId of tableIds) {
    const clash = await portal2FindClash(tableId, date, start, end)
    if (clash) throw createError({ statusCode: 409, statusMessage: clash })
  }

  const { data, error } = await useSupabaseAdmin()
    .from('one_off_events')
    .insert({ name: 'Spärrat', event_date: date, start_time: start, end_time: end, table_ids: tableIds, active: true, is_block: true, note: note || null, created_by: user.email })
    .select('id')
    .single()

  if (error) {
    throw createError({ statusCode: 500, statusMessage: /is_block|note|created_by/.test(error.message) ? 'Kör migration 0047 i Supabase först' : error.message })
  }

  setResponseStatus(event, 201)
  return { id: (data as any).id }
})
