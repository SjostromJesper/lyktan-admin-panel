// Portal 2.0 — update one entry: payment, completed (picked up / checked in / …), cancelled,
// promote from the waitlist, quantity, note.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'products', 'edit')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt id' })

  const b = (await readBody(event)) ?? {}
  const supabase = useSupabaseAdmin()

  const { data: entry } = await supabase.from('portal2_list_entries').select('id, list_id, quantity, paid_kr, status, portal2_lists ( uses_payment, price_kr, max_per_person, total_cap )').eq('id', id).maybeSingle()
  if (!entry) throw createError({ statusCode: 404, statusMessage: 'Raden hittades inte' })
  const E = entry as any
  const L = E.portal2_lists

  const holdingOthers = async () => {
    const { data } = await supabase.from('portal2_list_entries').select('quantity').eq('list_id', E.list_id).in('status', ['registered', 'paid', 'completed']).neq('id', id)
    return ((data ?? []) as any[]).reduce((s, e) => s + e.quantity, 0)
  }

  const patch: Record<string, unknown> = {}

  if ('quantity' in b) {
    const q = Number(b.quantity)
    if (!Number.isInteger(q) || q < 1) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt antal' })
    if (q > L.max_per_person) throw createError({ statusCode: 409, statusMessage: `Max ${L.max_per_person} per person.` })
    if (L.total_cap !== null && E.status !== 'waitlist' && (await holdingOthers()) + q > L.total_cap) throw createError({ statusCode: 409, statusMessage: 'Det får inte plats.' })
    patch.quantity = q
  }

  if ('paidKr' in b) {
    const p = Number(b.paidKr)
    if (!Number.isInteger(p) || p < 0) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt belopp' })
    patch.paid_kr = p
  }

  if (typeof b.note === 'string') patch.note = b.note.trim().slice(0, 200) || null

  if (typeof b.status === 'string') {
    if (!['registered', 'paid', 'completed', 'cancelled', 'waitlist'].includes(b.status)) throw createError({ statusCode: 400, statusMessage: 'Ogiltig status' })
    // Moving someone up from the waitlist needs a free place.
    if (E.status === 'waitlist' && ['registered', 'paid', 'completed'].includes(b.status) && L.total_cap !== null) {
      const q = (patch.quantity as number | undefined) ?? E.quantity
      if ((await holdingOthers()) + q > L.total_cap) throw createError({ statusCode: 409, statusMessage: 'Ingen plats ledig än.' })
    }
    patch.status = b.status
    patch.completed_at = b.status === 'completed' ? new Date().toISOString() : null
  } else if ('paidKr' in b && E.status !== 'completed' && E.status !== 'cancelled' && E.status !== 'waitlist' && L.uses_payment && L.price_kr !== null) {
    const qty = (patch.quantity as number | undefined) ?? E.quantity
    patch.status = (patch.paid_kr as number) >= L.price_kr * qty ? 'paid' : 'registered'
  }

  if (!Object.keys(patch).length) throw createError({ statusCode: 400, statusMessage: 'Inget att uppdatera' })

  const { error } = await supabase.from('portal2_list_entries').update(patch).eq('id', id)
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })
  return { ok: true }
})
