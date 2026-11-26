// Portal 2.0 — all lists with totals. Needs migration 0049.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'products', 'view')

  const supabase = useSupabaseAdmin()
  const { data: lists, error } = await supabase.from('portal2_lists').select('id, name, kind, description, event_date, opens_at, closes_at, uses_payment, price_kr, total_cap, status, created_at').order('created_at', { ascending: false })

  if (error) {
    if (/portal2_lists|does not exist|schema cache/.test(error.message)) return { migrated: false, lists: [] }
    throw createError({ statusCode: 500, statusMessage: error.message })
  }

  const ids = (lists ?? []).map((l: any) => l.id)
  const { data: entries } = ids.length ? await supabase.from('portal2_list_entries').select('list_id, quantity, paid_kr, status').in('list_id', ids) : { data: [] as any[] }

  return {
    migrated: true,
    lists: (lists ?? []).map((l: any) => {
      const mine = ((entries ?? []) as any[]).filter((e) => e.list_id === l.id)
      const holding = mine.filter((e) => ['registered', 'paid', 'completed'].includes(e.status))
      return { ...l, count: holding.reduce((s, e) => s + e.quantity, 0), waiting: mine.filter((e) => e.status === 'waitlist').length, paidKr: holding.reduce((s, e) => s + e.paid_kr, 0) }
    })
  }
})
