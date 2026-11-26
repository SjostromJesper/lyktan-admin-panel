// Portal 2.0 — ta bort en QR-kod. De som redan hämtat achievementen behåller den.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const { error } = await useSupabaseAdmin().from('achievement_codes').delete().eq('id', getRouterParam(event, 'id')!)
  if (error) throw portal2KontonError(error.message)
  return { ok: true }
})
