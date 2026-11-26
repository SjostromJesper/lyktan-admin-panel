// Portal 2.0 — ta bort en achievement. Utdelningar och QR-koder tas bort med den, och likaså belöns-XP som den gett.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const id = getRouterParam(event, 'id')!
  const supabase = useSupabaseAdmin()

  await portal2RemoveReward(supabase, id)
  const { error } = await supabase.from('achievements').delete().eq('id', id)
  if (error) throw portal2KontonError(error.message)

  return { ok: true }
})
