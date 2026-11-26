// Portal 2.0 — personalen delar ut en achievement till en medlem (oavsett typ, fönster och gräns).
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'members', 'edit')
  const id = getRouterParam(event, 'id')!
  const body = (await readBody(event)) ?? {}
  const memberId = String(body.memberId ?? '')
  const note = String(body.note ?? '').trim().slice(0, 200) || null
  const supabase = useSupabaseAdmin()

  if (!/^[0-9a-f-]{36}$/i.test(memberId)) throw createError({ statusCode: 400, statusMessage: 'Välj en medlem' })

  const [{ data: ach }, { data: member }] = await Promise.all([
    supabase.from('achievements').select('*').eq('id', id).maybeSingle(),
    supabase.from('members').select('id').eq('id', memberId).maybeSingle()
  ])
  if (!ach) throw createError({ statusCode: 404, statusMessage: 'Achievementen finns inte' })
  if (!member) throw createError({ statusCode: 404, statusMessage: 'Medlemmen finns inte' })

  const { error } = await supabase.from('member_achievements').insert({ member_id: memberId, achievement_id: id, source: 'manual', awarded_by: user.email, note })
  if (error) {
    if ((error as any).code === '23505') throw createError({ statusCode: 409, statusMessage: 'Medlemmen har redan den här achievementen' })
    throw portal2KontonError(error.message)
  }

  await portal2GrantReward(supabase, memberId, ach, user.email)
  setResponseStatus(event, 201)
  return { ok: true }
})
