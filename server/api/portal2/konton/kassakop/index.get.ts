// Portal 2.0 — kassaköp: snabbval (butiksprodukter) och de senaste registreringarna.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'view')
  const supabase = useSupabaseAdmin()

  const [items, lines] = await Promise.all([
    supabase.from('shop_items').select('*').order('sort').order('name'),
    supabase.from('purchase_lines').select('shopify_order_id, shopify_line_item_id, member_id, title, quantity, amount_cents, created_by, purchased_at').eq('source', 'kassa').order('purchased_at', { ascending: false }).limit(300)
  ])

  if (items.error) {
    if (/shop_items|schema cache|does not exist/i.test(items.error.message)) return { migrated: false, items: [], recent: [] }
    throw createError({ statusCode: 500, statusMessage: items.error.message })
  }
  if (lines.error) throw createError({ statusCode: 500, statusMessage: lines.error.message })

  // Gruppera raderna per registrering (en registrering = ett köp) och ta de 25 senaste.
  const groups = new Map<string, any>()
  for (const l of (lines.data ?? []) as any[]) {
    const g = groups.get(l.shopify_order_id) ?? { id: String(l.shopify_order_id).replace(/^kassa:/, ''), memberId: l.member_id, createdBy: l.created_by, at: l.purchased_at, totalKr: 0, lines: [] as any[] }
    g.totalKr += Number(l.amount_cents) / 100
    g.lines.push({ title: l.title, quantity: l.quantity, amountKr: Number(l.amount_cents) / 100 })
    groups.set(l.shopify_order_id, g)
  }
  const recent = [...groups.values()].slice(0, 25)

  const ids = [...new Set(recent.map((r) => r.memberId))]
  const { data: members } = ids.length ? await supabase.from('members').select('id, first_name, last_name, email').in('id', ids) : { data: [] }
  const byId = new Map(((members ?? []) as any[]).map((m) => [m.id, m]))

  return {
    migrated: true,
    items: ((items.data ?? []) as any[]).map((i) => ({ id: i.id, name: i.name, priceKr: i.price_kr === null ? null : Number(i.price_kr), tags: i.tags ?? [], active: i.active })),
    recent: recent.map((r) => {
      const m: any = byId.get(r.memberId)
      return { ...r, totalKr: Math.round(r.totalKr * 100) / 100, memberName: m ? `${m.first_name} ${m.last_name}`.trim() || m.email || 'Okänd' : 'Okänd' }
    })
  }
})
