// Tar bort snabbvalet. Redan registrerade köp påverkas inte.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const { error } = await useSupabaseAdmin().from('shop_items').delete().eq('id', getRouterParam(event, 'id')!)
  if (error) throw portal2KontonError(error.message)
  return { ok: true }
})
