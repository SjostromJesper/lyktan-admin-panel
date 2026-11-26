// Portal 2.0 — justera XP för hand (plus eller minus) till kontots level eller ett spel. Loggas med vem och varför.
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'members', 'edit')
  const id = getRouterParam(event, 'id')!
  const { amount, note, skillId } = portal2ParseXpAdjust(await readBody(event))
  const supabase = useSupabaseAdmin()

  const { data: member } = await supabase.from('members').select('id').eq('id', id).maybeSingle()
  if (!member) throw createError({ statusCode: 404, statusMessage: 'Medlemmen finns inte' })

  if (skillId) {
    const { data: skill } = await supabase.from('skills').select('id').eq('id', skillId).maybeSingle()
    if (!skill) throw createError({ statusCode: 400, statusMessage: 'Spelet finns inte' })
  }

  const { error } = await supabase.from('xp_events').insert({ member_id: id, skill_id: skillId, source: 'bonus', xp: amount, note: `Justering · ${note}`.slice(0, 140), created_by: user.email })
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })

  setResponseStatus(event, 201)
  return { ok: true }
})
