// Portal 2.0 — lägg till eller dra av store credit på en medlem. Skapar saldot första gången. Aldrig under 0.
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'store_credit', 'edit')
  const id = getRouterParam(event, 'id')!
  const { deltaKr, note } = portal2ParseCreditAdjust(await readBody(event))

  const { data, error } = await useSupabaseAdmin().rpc('credit_adjust', { p_member: id, p_delta: deltaKr, p_note: note, p_by: user.email })
  if (error) {
    if (/credit_adjust|schema cache|does not exist/i.test(error.message) && !/överstiger|Medlemmen|belopp/.test(error.message)) throw createError({ statusCode: 500, statusMessage: 'Kör migration 0059 i Supabase först' })
    throw createError({ statusCode: 409, statusMessage: error.message })
  }

  setResponseStatus(event, 201)
  return { balanceKr: Number(data) }
})
