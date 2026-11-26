// Portal 2.0 — store credit: justera saldo, koppla saldo till medlem och avbryta en kunds kod.
// Avbrytandet speglar web/server/utils/credit.ts (closeOpenCode): rabattkoden stängs av i Shopify först och
// beloppet återförs bara om koden inte hunnit användas.

export const portal2ParseCreditAdjust = (b: any) => {
  const delta = Number(String(b?.deltaKr ?? '').replace(',', '.'))
  if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 100000) throw createError({ statusCode: 400, statusMessage: 'Ange ett belopp i kronor (inte 0)' })
  const note = String(b?.note ?? '').trim().replace(/\s+/g, ' ').slice(0, 140)
  if (note.length < 3) throw createError({ statusCode: 400, statusMessage: 'Skriv en kort anteckning om varför' })
  return { deltaKr: Math.round(delta * 100) / 100, note }
}

type CodeRow = { id: string, status: string, shopify_discount_id: string | null }

const usageOf = async (discountId: string): Promise<number | null> => {
  const data: any = await shopifyAdminGraphql(`
    query CreditCodeUsage($id: ID!) { codeDiscountNode(id: $id) { codeDiscount { ... on DiscountCodeBasic { asyncUsageCount } } } }
  `, { id: discountId })
  const d = data.codeDiscountNode?.codeDiscount
  return d ? Number(d.asyncUsageCount ?? 0) : null
}

/** Personalen avbryter en kunds aktiva kod. Returnerar vad som hände. */
export const portal2CancelCreditCode = async (supabase: any, code: CodeRow, by: string) => {
  const close = async (status: 'used' | 'cancelled', refund: boolean, note: string | null) => {
    const { data, error } = await supabase.rpc('credit_close_code', { p_code: code.id, p_status: status, p_refund: refund, p_note: note, p_by: by })
    if (error) throw createError({ statusCode: 500, statusMessage: error.message })
    return data as { status: string, refunded?: boolean }
  }

  if (code.status !== 'active' && code.status !== 'creating') throw createError({ statusCode: 409, statusMessage: 'Koden är inte aktiv.' })

  if (code.shopify_discount_id) {
    const before = await usageOf(code.shopify_discount_id)
    if (before !== null && before >= 1) return { status: (await close('used', false, null)).status, refunded: false }

    const res: any = await shopifyAdminGraphql(`
      mutation CreditCodeOff($id: ID!) { discountCodeDeactivate(id: $id) { userErrors { message } } }
    `, { id: code.shopify_discount_id })
    if (res.discountCodeDeactivate?.userErrors?.length) throw createError({ statusCode: 502, statusMessage: 'Kunde inte stänga av koden i Shopify, så saldot rördes inte. Försök igen.' })

    const after = await usageOf(code.shopify_discount_id)
    if (after !== null && after >= 1) return { status: (await close('used', false, null)).status, refunded: false }
  }

  const r = await close('cancelled', true, `Avbruten av personal (${by})`)
  return { status: r.status, refunded: Boolean(r.refunded) }
}
