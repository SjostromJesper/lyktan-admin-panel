// Portal 2.0 — ta tillbaka en utdelad achievement (och dess belöns-XP).
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const id = getRouterParam(event, 'id')!
  const memberId = getRouterParam(event, 'memberId')!
  const supabase = useSupabaseAdmin()

  const { error } = await supabase.from('member_achievements').delete().eq('achievement_id', id).eq('member_id', memberId)
  if (error) throw portal2KontonError(error.message)
  await portal2RemoveReward(supabase, id, memberId)

  return { ok: true }
})
