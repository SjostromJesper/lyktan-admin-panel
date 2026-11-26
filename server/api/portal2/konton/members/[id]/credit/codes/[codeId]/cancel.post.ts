// Portal 2.0 — avbryt en kunds aktiva kod (t.ex. om hen tappat bort den eller bett om det). Beloppet återförs
// om koden inte hunnit användas.
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'store_credit', 'edit')
  const id = getRouterParam(event, 'id')!
  const codeId = getRouterParam(event, 'codeId')!
  const supabase = useSupabaseAdmin()

  const { data: code } = await supabase.from('store_credit_codes').select('id, status, shopify_discount_id').eq('id', codeId).eq('member_id', id).maybeSingle()
  if (!code) throw createError({ statusCode: 404, statusMessage: 'Koden finns inte' })

  return await portal2CancelCreditCode(supabase, code as any, user.email)
})
