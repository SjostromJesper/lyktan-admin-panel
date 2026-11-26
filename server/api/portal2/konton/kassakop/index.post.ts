// Portal 2.0 — registrera ett butiksköp för en medlem. Ger köprader (för achievements på produkt/kategori)
// och XP till kontots level (1 XP per hel krona). Achievements delas ut när kunden öppnar sitt konto.
import { randomUUID } from 'node:crypto'

export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'members', 'edit')
  const body = (await readBody(event)) ?? {}
  const memberId = String(body.memberId ?? '')
  const lines = portal2ParseKassaLines(body.lines)
  const supabase = useSupabaseAdmin()

  if (!/^[0-9a-f-]{36}$/i.test(memberId)) throw createError({ statusCode: 400, statusMessage: 'Välj en medlem' })
  const { data: member } = await supabase.from('members').select('id').eq('id', memberId).maybeSingle()
  if (!member) throw createError({ statusCode: 404, statusMessage: 'Medlemmen finns inte' })

  // Rader med en Shopify-produkt får namn, typ, taggar och kollektioner från Shopify (så att achievements räknar dem).
  const productIds = lines.flatMap((l) => (l.productId ? [l.productId] : []))
  let products: Awaited<ReturnType<typeof portal2LoadKassaProducts>> = new Map()
  if (productIds.length) {
    try {
      products = await portal2LoadKassaProducts(productIds)
    } catch (err: any) {
      throw createError({ statusCode: 502, statusMessage: `Kunde inte hämta produkterna från Shopify: ${err?.statusMessage || err?.message || 'okänt fel'}` })
    }
    const missing = productIds.find((id) => !products.has(id))
    if (missing) throw createError({ statusCode: 404, statusMessage: 'En av produkterna finns inte längre i Shopify. Ladda om sidan och välj igen.' })
  }

  const registrationId = randomUUID()
  const orderId = `kassa:${registrationId}`

  // Namnet på en Shopify-produkt är Shopifys; lokala rader behåller det personalen skrev.
  const resolved = lines.map((l) => {
    const p = l.productId ? products.get(l.productId) : undefined
    return { ...l, title: (p?.title || l.title || 'Produkt').slice(0, 120), info: p }
  })

  const { error } = await supabase.from('purchase_lines').insert(resolved.map((l, i) => ({
    member_id: memberId, shopify_order_id: orderId, shopify_line_item_id: String(i + 1), shopify_product_id: l.productId,
    title: l.title, quantity: l.quantity, amount_cents: l.amountCents, source: 'kassa', created_by: user.email,
    tags: l.info ? l.info.tags : l.tags, product_type: l.info?.productType ?? '', vendor: l.info?.vendor ?? '', collections: l.info?.collections ?? []
  })))
  if (error) throw portal2KontonError(error.message)

  const xpRows = resolved.flatMap((l, i) => portal2KassaXp(l.amountCents) > 0 ? [{
    member_id: memberId, skill_id: null, source: 'kassa', xp: portal2KassaXp(l.amountCents), shopify_order_id: orderId, shopify_line_item_id: String(i + 1),
    note: `Köp i butik · ${l.title}${l.quantity > 1 ? ` ×${l.quantity}` : ''}`.slice(0, 140), created_by: user.email
  }] : [])

  if (xpRows.length) {
    const { error: xpError } = await supabase.from('xp_events').insert(xpRows)
    if (xpError) {
      // Håll köpet och XP:n ihop: ångra raderna om XP:n inte gick att skriva.
      await supabase.from('purchase_lines').delete().eq('shopify_order_id', orderId)
      throw portal2KontonError(xpError.message)
    }
  }

  // Dela ut achievements som köpet gav direkt (ett fel här påverkar inte köpet).
  const awards = await portal2AwardAchievements(memberId)

  setResponseStatus(event, 201)
  return { id: registrationId, xp: xpRows.reduce((s, r) => s + r.xp, 0), lines: resolved.length, awarded: awards.awarded, awardNote: awards.note }
})
