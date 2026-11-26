// Portal 2.0 — delete a weekly event rule. Upcoming ticket events without signups are taken off the
// site; ones with signups are kept and reported (nothing sold is removed silently).
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'bookings', 'edit')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt id' })

  const supabase = useSupabaseAdmin()
  const sync = await portal2SyncOccurrences(id, { deleting: true, confirmSold: false })
  if (sync.cancelBlocked.length) {
    throw createError({ statusCode: 409, statusMessage: `Det finns anmälda på ${sync.cancelBlocked.length} kommande tillfällen (${sync.cancelBlocked.join(', ')}). Avboka eller hantera dem först.` })
  }

  const { error } = await supabase.from('recurring_events').delete().eq('id', id)
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })
  return { ok: true, sync }
})
