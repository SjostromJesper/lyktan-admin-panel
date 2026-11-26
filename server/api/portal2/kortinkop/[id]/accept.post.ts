import type { OfferStatus } from '../../../../utils/kortinkop'

// Portal 2.0 — the customer accepts the buy offer. Moves the offer to
// "accepted" (locking totals via the existing status route logic) and opens
// an empty scan batch for the cards, so scanning them later is a single step.
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'kortinkop', 'edit')
  await requireAccess(event, 'scan', 'edit')

  const id = getRouterParam(event, 'id')
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Id saknas' })

  const supabase = useSupabaseAdmin()

  const { data: offer, error } = await supabase.from('buy_offers').select('id, number, status').eq('id', id).single()
  if (error || !offer) throw createError({ statusCode: 404, statusMessage: 'Erbjudandet hittades inte' })

  // draft -> offered -> accepted, using the same transition rules as the old page.
  const steps: OfferStatus[] = offer.status === 'draft' ? ['offered', 'accepted'] : offer.status === 'offered' ? ['accepted'] : []
  if (!steps.length && offer.status !== 'accepted') throw createError({ statusCode: 409, statusMessage: `Erbjudandet har status "${offer.status}" och kan inte accepteras` })

  for (const status of steps) {
    await $fetch(`/api/kortinkop/${id}/status`, { method: 'POST', body: { status }, headers: { cookie: getHeader(event, 'cookie') ?? '' } })
  }

  const { data: batch, error: batchError } = await supabase
    .from('scan_batches')
    .insert({ name: `Inköp ${offer.number}`, note: `Från kortinköp ${offer.number}`, status: 'uploading', created_by: user.email })
    .select('id, batch_no')
    .single()

  if (batchError) throw createError({ statusCode: 500, statusMessage: batchError.message })

  return { ok: true, batch }
})
