// Portal 2.0 — cancel ({cancel: true}) or restore ({cancel: false}) a single occurrence of a weekly event.
// A cancelled occurrence is taken off the site; if people have signed up the request is refused
// unless confirmSold is true.
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'bookings', 'edit')

  const body = (await readBody(event)) ?? {}
  const recurringId = String(body.recurringId ?? '')
  const date = String(body.date ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(recurringId) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt tillfälle' })

  const supabase = useSupabaseAdmin()

  if (body.cancel === false) {
    const { error } = await supabase.from('recurring_event_exceptions').delete().eq('recurring_event_id', recurringId).eq('event_date', date)
    if (error) throw createError({ statusCode: 500, statusMessage: /recurring_event_exceptions/.test(error.message) ? 'Kör migration 0047 i Supabase först' : error.message })
    const sync = await portal2SyncOccurrences(recurringId, { confirmSold: false })
    return { ok: true, sync }
  }

  const { error } = await supabase.from('recurring_event_exceptions').upsert({ recurring_event_id: recurringId, event_date: date, note: String(body.note ?? '').trim().slice(0, 200) || null, created_by: user.email }, { onConflict: 'recurring_event_id,event_date' })
  if (error) throw createError({ statusCode: 500, statusMessage: /recurring_event_exceptions/.test(error.message) ? 'Kör migration 0047 i Supabase först' : error.message })

  const sync = await portal2SyncOccurrences(recurringId, { confirmSold: body.confirmSold === true })
  if (sync.cancelBlocked.length) {
    // Roll back: don't cancel a date people have bought tickets for without confirmation.
    await supabase.from('recurring_event_exceptions').delete().eq('recurring_event_id', recurringId).eq('event_date', date)
    throw createError({ statusCode: 409, statusMessage: `Det finns anmälda på ${sync.cancelBlocked.join(', ')}. Bekräfta för att ställa in ändå.` })
  }
  return { ok: true, sync }
})
