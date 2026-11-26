// Portal 2.0 — remove a table block (only rows marked is_block can be removed here).
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'bookings', 'edit')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt id' })

  const { data, error } = await useSupabaseAdmin().from('one_off_events').delete().eq('id', id).eq('is_block', true).select('id')
  if (error) throw createError({ statusCode: 500, statusMessage: /is_block/.test(error.message) ? 'Kör migration 0047 i Supabase först' : error.message })
  if (!data?.length) throw createError({ statusCode: 404, statusMessage: 'Spärren hittades inte' })

  return { ok: true }
})
