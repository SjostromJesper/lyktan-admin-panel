// Portal 2.0 — one list with its entries.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'products', 'view')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt id' })

  const supabase = useSupabaseAdmin()
  const { data: list, error } = await supabase.from('portal2_lists').select('*').eq('id', id).maybeSingle()
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })
  if (!list) throw createError({ statusCode: 404, statusMessage: 'Listan hittades inte' })

  const { data: entries, error: entriesError } = await supabase.from('portal2_list_entries').select('*').eq('list_id', id).order('created_at', { ascending: true })
  if (entriesError) throw createError({ statusCode: 500, statusMessage: entriesError.message })

  return { list, entries: entries ?? [] }
})
