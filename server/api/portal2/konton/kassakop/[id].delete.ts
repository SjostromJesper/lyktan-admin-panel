// Portal 2.0 — ångra ett registrerat butiksköp (köprader och XP tas bort).
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const id = getRouterParam(event, 'id')!
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt id' })
  const orderId = `kassa:${id}`
  const supabase = useSupabaseAdmin()

  const { error: xpError } = await supabase.from('xp_events').delete().eq('source', 'kassa').eq('shopify_order_id', orderId)
  if (xpError) throw portal2KontonError(xpError.message)
  const { error } = await supabase.from('purchase_lines').delete().eq('source', 'kassa').eq('shopify_order_id', orderId)
  if (error) throw portal2KontonError(error.message)

  return { ok: true }
})
