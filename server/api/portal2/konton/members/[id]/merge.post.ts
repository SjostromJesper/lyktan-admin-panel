// Portal 2.0 — slå ihop en medlem (källan) i denna medlem ([id], målet). Allt sker i en transaktion i databasen.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const targetId = getRouterParam(event, 'id')!
  const body = (await readBody(event)) ?? {}
  const sourceId = String(body.sourceId ?? '')

  if (!/^[0-9a-f-]{36}$/i.test(sourceId) || sourceId === targetId) throw createError({ statusCode: 400, statusMessage: 'Välj en annan medlem att slå ihop med' })

  const { data, error } = await useSupabaseAdmin().rpc('merge_members', { p_source: sourceId, p_target: targetId })
  if (error) {
    if (/merge_members|schema cache|does not exist/i.test(error.message) && !/Båda|Medlemmen finns inte|Samma/.test(error.message)) throw createError({ statusCode: 500, statusMessage: 'Kör migration 0058 i Supabase först' })
    throw createError({ statusCode: 409, statusMessage: error.message })
  }

  return { ok: true, moved: data }
})
