// Portal 2.0 — ångra en registrering av ett event (deltagande- och vinst-XP tas bort).
// Achievements som redan delats ut på grund av eventet ligger kvar.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const key = String(getRouterParam(event, 'key') ?? '')
  if (!/^\d{4}-\d{2}-\d{2}:[a-z0-9-]{1,40}$/.test(key)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt event' })
  const supabase = useSupabaseAdmin()

  const a = await supabase.from('xp_events').delete({ count: 'exact' }).eq('source', 'event').eq('event_ref', `attend:${key}`)
  const b = await supabase.from('xp_events').delete({ count: 'exact' }).eq('source', 'bonus').eq('event_ref', `placement:${key}`)
  if (a.error || b.error) throw createError({ statusCode: 500, statusMessage: (a.error ?? b.error)!.message })

  return { ok: true, removed: (a.count ?? 0) + (b.count ?? 0) }
})
