// Portal 2.0 — nytt snabbval för en butiksprodukt (t.ex. Monster 25 kr).
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'members', 'edit')
  const fields = portal2ParseShopItem((await readBody(event)) ?? {})

  const { data, error } = await useSupabaseAdmin().from('shop_items').insert({ ...fields, created_by: user.email }).select('id').single()
  if (error) throw portal2KontonError(error.message)

  setResponseStatus(event, 201)
  return { id: (data as any).id }
})
