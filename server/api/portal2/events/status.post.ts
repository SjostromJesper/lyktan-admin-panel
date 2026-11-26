// Portal 2.0 — portal registration per event ("Registrerat i portal"). Needs migration 0047 (event_status).
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'events', 'edit')

  const body = (await readBody(event)) ?? {}
  const key = String(body.eventKey ?? '')
  if (!/^(s:\d+:\d*|o:[0-9a-f-]{36}|r:[0-9a-f-]{36}:\d{4}-\d{2}-\d{2})$/i.test(key)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt event' })

  const row: Record<string, unknown> = { event_key: key, updated_by: user.email, updated_at: new Date().toISOString() }
  if (typeof body.portalRegistered === 'boolean') row.portal_registered = body.portalRegistered
  if (typeof body.portalName === 'string') row.portal_name = body.portalName.trim().slice(0, 80) || null
  if (typeof body.publisherEventId === 'string') row.publisher_event_id = body.publisherEventId.trim().slice(0, 80) || null

  const { error } = await useSupabaseAdmin().from('event_status').upsert(row, { onConflict: 'event_key' })
  if (error) throw createError({ statusCode: 500, statusMessage: /event_status/.test(error.message) ? 'Kör migration 0047 i Supabase först' : error.message })

  return { ok: true }
})
