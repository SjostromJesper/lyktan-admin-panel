// Portal 2.0 — batches for the "Skanna in" page, with shelf/label info.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'scan', 'view')

  const supabase = useSupabaseAdmin()

  const { data: batches, error } = await supabase
    .from('scan_batches')
    .select('id, name, note, status, created_at, batch_no, shelf_color, shelf_plan')
    .order('created_at', { ascending: false })
    .limit(100)

  if (error) {
    throw createError({
      statusCode: 500,
      statusMessage: /batch_no|shelf_/.test(error.message) ? 'Kör migration 0046_portal2_shelves.sql i Supabase först' : error.message
    })
  }

  const ids = (batches ?? []).map((b) => b.id)
  const counts = new Map<string, number>()

  if (ids.length) {
    const { data: items } = await supabase.from('scan_items').select('batch_id').in('batch_id', ids)
    for (const item of items ?? []) counts.set(item.batch_id, (counts.get(item.batch_id) ?? 0) + 1)
  }

  return { batches: (batches ?? []).map((b) => ({ ...b, item_count: counts.get(b.id) ?? 0 })) }
})
