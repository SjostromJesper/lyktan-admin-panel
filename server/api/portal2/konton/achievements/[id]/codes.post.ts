// Portal 2.0 — skapa en QR-kod för en achievement (en per eventkväll, plats, osv.).
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'members', 'edit')
  const achievementId = getRouterParam(event, 'id')!
  const fields = portal2ParseCode((await readBody(event)) ?? {})
  const supabase = useSupabaseAdmin()

  const { data: ach } = await supabase.from('achievements').select('id, kind').eq('id', achievementId).maybeSingle()
  if (!ach) throw createError({ statusCode: 404, statusMessage: 'Achievementen finns inte' })
  if ((ach as any).kind === 'auto') throw createError({ statusCode: 400, statusMessage: 'Automatiska achievements delas ut av en regel och kan inte ha QR-kod. Byt typ till "QR-kod" först.' })

  // Koden är slumpad; en krock är osannolik men prövas om.
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, error } = await supabase.from('achievement_codes').insert({ ...fields, achievement_id: achievementId, code: portal2RandomCode(), created_by: user.email }).select('id, code').single()
    if (!error) { setResponseStatus(event, 201); return { id: (data as any).id, code: (data as any).code } }
    if ((error as any).code !== '23505') throw portal2KontonError(error.message)
  }
  throw createError({ statusCode: 500, statusMessage: 'Kunde inte skapa en unik kod. Försök igen.' })
})
