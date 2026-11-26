// Portal 2.0 — copy a list's settings into a new, empty list (e.g. next week's league).
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'products', 'edit')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt id' })

  const supabase = useSupabaseAdmin()
  const { data: src } = await supabase.from('portal2_lists').select('*').eq('id', id).maybeSingle()
  if (!src) throw createError({ statusCode: 404, statusMessage: 'Listan hittades inte' })

  const { id: _id, created_at: _c, created_by: _b, status: _s, ...rest } = src as any
  const { data, error } = await supabase.from('portal2_lists').insert({ ...rest, name: `${rest.name} (kopia)`, status: 'open', created_by: user.email }).select('id').single()
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })

  setResponseStatus(event, 201)
  return { id: (data as any).id }
})
