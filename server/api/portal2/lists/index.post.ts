// Portal 2.0 — create a list with its settings.
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'products', 'edit')

  const settings = portal2ParseListSettings((await readBody(event)) ?? {})
  const { data, error } = await useSupabaseAdmin().from('portal2_lists').insert({ ...settings, created_by: user.email }).select('id').single()
  if (error) throw createError({ statusCode: 500, statusMessage: /portal2_lists|does not exist|schema cache/.test(error.message) ? 'Kör migration 0049 i Supabase först' : error.message })

  setResponseStatus(event, 201)
  return { id: (data as any).id }
})
