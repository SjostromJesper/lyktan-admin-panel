export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const fields = portal2ParseShopItem((await readBody(event)) ?? {}, true)
  if (!Object.keys(fields).length) throw createError({ statusCode: 400, statusMessage: 'Inget att ändra' })

  const { error } = await useSupabaseAdmin().from('shop_items').update(fields).eq('id', getRouterParam(event, 'id')!)
  if (error) throw portal2KontonError(error.message)
  return { ok: true }
})
