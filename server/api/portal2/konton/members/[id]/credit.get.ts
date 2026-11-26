// Portal 2.0 — en medlems store credit: saldo, historik, koder och obundna saldon som går att koppla hit.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'store_credit', 'view')
  const id = getRouterParam(event, 'id')!
  const supabase = useSupabaseAdmin()

  const { data: account, error } = await supabase.from('store_credit_accounts').select('id, customer_name, balance_kr, member_id').eq('member_id', id).maybeSingle()
  if (error) {
    if (/member_id|schema cache|does not exist/i.test(error.message)) return { migrated: false }
    throw createError({ statusCode: 500, statusMessage: error.message })
  }

  const [tx, codes, unlinked] = await Promise.all([
    account ? supabase.from('store_credit_transactions').select('id, amount_kr, note, kind, created_by, created_at').eq('account_id', (account as any).id).order('created_at', { ascending: false }).limit(30) : Promise.resolve({ data: [] as any[] }),
    supabase.from('store_credit_codes').select('id, code, amount_kr, status, shopify_discount_id, expires_at, created_at, used_at').eq('member_id', id).order('created_at', { ascending: false }).limit(50),
    account ? Promise.resolve({ data: [] as any[] }) : supabase.from('store_credit_accounts').select('id, customer_name, balance_kr').is('member_id', null).order('customer_name')
  ])

  return {
    migrated: true,
    account: account ? { id: (account as any).id, balanceKr: Number((account as any).balance_kr), customerName: (account as any).customer_name } : null,
    history: ((tx.data ?? []) as any[]).map((t) => ({ id: t.id, amountKr: Number(t.amount_kr), note: t.note, kind: t.kind, createdBy: t.created_by, createdAt: t.created_at })),
    codes: ((codes.data ?? []) as any[]).map((c) => ({ id: c.id, code: c.code, amountKr: Number(c.amount_kr), status: c.status, expiresAt: c.expires_at, createdAt: c.created_at, usedAt: c.used_at })),
    unlinkedAccounts: ((unlinked.data ?? []) as any[]).map((a) => ({ id: a.id, name: a.customer_name, balanceKr: Number(a.balance_kr) }))
  }
})
