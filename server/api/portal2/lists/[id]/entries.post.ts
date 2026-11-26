// Portal 2.0 — register a person on a list, applying that list's rules: open/close dates, required
// contact details, custom questions, max per person, total cap (or waitlist) and payment.
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'products', 'edit')

  const listId = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(listId)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt id' })

  const b = (await readBody(event)) ?? {}
  const name = String(b.personName ?? '').trim().slice(0, 120)
  const phone = portal2NormPhone(String(b.phone ?? '')).slice(0, 30)
  const email = String(b.email ?? '').trim().toLowerCase().slice(0, 120)
  const quantity = Number(b.quantity ?? 1)
  const paidKr = Number(b.paidKr ?? 0)

  const supabase = useSupabaseAdmin()
  const { data: list } = await supabase.from('portal2_lists').select('*').eq('id', listId).maybeSingle()
  if (!list) throw createError({ statusCode: 404, statusMessage: 'Listan hittades inte' })
  const L = list as any

  const today = getStockholmTodayIso()
  if (L.status !== 'open') throw createError({ statusCode: 409, statusMessage: 'Listan är stängd.' })
  if (L.opens_at && today < L.opens_at) throw createError({ statusCode: 409, statusMessage: `Listan öppnar ${L.opens_at}.` })
  if (L.closes_at && today > L.closes_at) throw createError({ statusCode: 409, statusMessage: `Listan stängde ${L.closes_at}.` })

  if (!name) throw createError({ statusCode: 400, statusMessage: 'Namn saknas' })
  if (L.require_phone && !phone) throw createError({ statusCode: 400, statusMessage: 'Telefonnummer krävs på den här listan' })
  if (L.require_email && !email) throw createError({ statusCode: 400, statusMessage: 'E-post krävs på den här listan' })
  if (!Number.isInteger(quantity) || quantity < 1) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt antal' })
  if (!Number.isInteger(paidKr) || paidKr < 0) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt belopp' })

  // Custom questions.
  const answers: Record<string, string | boolean> = {}
  for (const f of (L.fields ?? []) as { key: string, label: string, type: string, options?: string[], required?: boolean }[]) {
    const raw = (b.answers ?? {})[f.key]
    if (f.type === 'checkbox') {
      answers[f.key] = Boolean(raw)
      if (f.required && !raw) throw createError({ statusCode: 400, statusMessage: `"${f.label}" måste bockas i` })
      continue
    }
    const value = String(raw ?? '').trim().slice(0, 200)
    if (f.required && !value) throw createError({ statusCode: 400, statusMessage: `"${f.label}" måste fyllas i` })
    if (value && f.type === 'select' && !f.options?.includes(value)) throw createError({ statusCode: 400, statusMessage: `Ogiltigt val för "${f.label}"` })
    if (value) answers[f.key] = value
  }

  const { data: existing, error } = await supabase.from('portal2_list_entries').select('person_name, phone, email, quantity, status').eq('list_id', listId).neq('status', 'cancelled')
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })
  const rows = (existing ?? []) as any[]

  // Same person = same phone, otherwise same e-mail, otherwise same name.
  const mine = rows.filter((e) => (phone && e.phone && portal2NormPhone(e.phone) === phone) || (!phone && email && e.email === email) || (!phone && !email && e.person_name.toLowerCase() === name.toLowerCase()))
  const already = mine.reduce((s, e) => s + e.quantity, 0)
  if (already + quantity > L.max_per_person) {
    throw createError({ statusCode: 409, statusMessage: already ? `${name} står redan på listan (${already} st). Max ${L.max_per_person} per person.` : `Max ${L.max_per_person} per person.` })
  }

  const holding = rows.filter((e) => e.status !== 'waitlist').reduce((s, e) => s + e.quantity, 0)
  let status: string = 'registered'
  if (L.total_cap !== null && holding + quantity > L.total_cap) {
    if (!L.waitlist_when_full) throw createError({ statusCode: 409, statusMessage: L.total_cap - holding <= 0 ? `Listan är full (${L.total_cap}).` : `Bara ${L.total_cap - holding} platser kvar.` })
    status = 'waitlist'
  }

  const paying = L.uses_payment
  if (status !== 'waitlist' && paying && L.price_kr !== null && paidKr >= L.price_kr * quantity) status = 'paid'

  const { data, error: insertError } = await supabase
    .from('portal2_list_entries')
    .insert({ list_id: listId, person_name: name, phone: phone || null, email: email || null, quantity, paid_kr: paying && status !== 'waitlist' ? paidKr : 0, status, answers, note: String(b.note ?? '').trim().slice(0, 200) || null, created_by: user.email })
    .select('id')
    .single()
  if (insertError) throw createError({ statusCode: 500, statusMessage: insertError.message })

  setResponseStatus(event, 201)
  return { id: (data as any).id, status }
})
