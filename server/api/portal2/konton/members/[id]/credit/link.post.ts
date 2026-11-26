// Portal 2.0 — koppla ett befintligt saldo (från den gamla kassaboken, som bara har ett namn) till denna medlem.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'store_credit', 'edit')
  const id = getRouterParam(event, 'id')!
  const accountId = String((await readBody(event))?.accountId ?? '')
  const supabase = useSupabaseAdmin()

  if (!/^[0-9a-f-]{36}$/i.test(accountId)) throw createError({ statusCode: 400, statusMessage: 'Välj ett saldo att koppla' })

  const { data: existing } = await supabase.from('store_credit_accounts').select('id').eq('member_id', id).maybeSingle()
  if (existing) throw createError({ statusCode: 409, statusMessage: 'Medlemmen har redan ett saldo.' })

  const { data, error } = await supabase.from('store_credit_accounts').update({ member_id: id }).eq('id', accountId).is('member_id', null).select('id').maybeSingle()
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })
  if (!data) throw createError({ statusCode: 409, statusMessage: 'Saldot är redan kopplat till någon annan.' })

  return { ok: true }
})
