// Portal 2.0 — change a list's settings or status.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'products', 'edit')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt id' })

  const patch = portal2ParseListSettings((await readBody(event)) ?? {}, true)
  if (!Object.keys(patch).length) throw createError({ statusCode: 400, statusMessage: 'Inget att uppdatera' })

  const { error } = await useSupabaseAdmin().from('portal2_lists').update(patch).eq('id', id)
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })
  return { ok: true }
})
