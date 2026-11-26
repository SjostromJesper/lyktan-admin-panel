// Portal 2.0 — "Kopiera till nästa vecka": duplicates a single-occasion event product as a DRAFT
// one week later (same price and seats). Events with several occasions are copied in Shopify.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'events', 'edit')

  const body = (await readBody(event)) ?? {}
  const productId = String(body.productId ?? '')
  if (!/^\d+$/.test(productId)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt event-id' })
  const gid = `gid://shopify/Product/${productId}`

  const src = await shopifyAdminGraphql(`#graphql
    query Portal2EventCopySrc($id: ID!) {
      product(id: $id) {
        title tags
        dateAndTime: metafield(namespace: "custom", key: "date_and_time") { value }
        variants(first: 5) { nodes { price inventoryQuantity } }
      }
    }
  `, { id: gid })

  const p = src.product
  if (!p?.tags?.includes('event')) throw createError({ statusCode: 400, statusMessage: 'Produkten är inte ett event' })
  if (p.variants.nodes.length !== 1) throw createError({ statusCode: 409, statusMessage: 'Eventet har flera tillfällen – kopiera det i Shopify.' })
  if (!p.dateAndTime?.value) throw createError({ statusCode: 409, statusMessage: 'Eventet saknar datum och tid.' })

  const next = new Date(new Date(p.dateAndTime.value).getTime() + 7 * 86400000)
  // Keep the Stockholm wall-clock time across a DST change.
  const parts = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(p.dateAndTime.value))
  const get = (t: string) => parts.find((x) => x.type === t)!.value
  const base = new Date(`${get('year')}-${get('month')}-${get('day')}T12:00:00Z`)
  base.setUTCDate(base.getUTCDate() + 7)
  const iso = portal2StockholmToIso(base.toISOString().slice(0, 10), `${get('hour') === '24' ? '00' : get('hour')}:${get('minute')}`)

  const dup = await shopifyAdminGraphql(`#graphql
    mutation Portal2EventDup($id: ID!, $title: String!) {
      productDuplicate(productId: $id, newTitle: $title, newStatus: DRAFT) {
        newProduct { id legacyResourceId variants(first: 1) { nodes { id inventoryItem { id } } } }
        userErrors { message }
      }
    }
  `, { id: gid, title: p.title })
  const errors = dup.productDuplicate?.userErrors ?? []
  if (errors.length || !dup.productDuplicate?.newProduct) throw createError({ statusCode: 502, statusMessage: errors.map((e: any) => e.message).join(', ') || 'Kunde inte kopiera' })

  const copy = dup.productDuplicate.newProduct
  const meta = await shopifyAdminGraphql(`#graphql
    mutation Portal2EventDate($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { message } } }
  `, { m: [{ ownerId: copy.id, namespace: 'custom', key: 'date_and_time', type: 'date_time', value: iso }] })

  const warnings: string[] = []
  if (meta.metafieldsSet?.userErrors?.length) warnings.push('Datumet kunde inte flyttas – ändra det i Shopify.')

  // Seats: Shopify may carry the source's stock over to the duplicate; set it to the full seat count either way.
  const sold = (await portal2TicketCounts()).get(`${productId}|*`) ?? 0
  const wantedSeats = Math.max(0, Number(p.variants.nodes[0].inventoryQuantity ?? 0)) + sold
  try {
    const levels = await shopifyAdminGraphql(`#graphql
      query Portal2CopyStock($id: ID!) { product(id: $id) { variants(first: 1) { nodes { inventoryQuantity } } } }
    `, { id: copy.id })
    const have = Number(levels.product?.variants?.nodes?.[0]?.inventoryQuantity ?? 0)
    if (wantedSeats !== have) await portal2AdjustStock(copy.variants.nodes[0].inventoryItem.id, wantedSeats - have)
  } catch (err: any) {
    warnings.push(`Platser kunde inte sättas: ${err?.statusMessage || err?.message}`)
  }

  return { productId: copy.legacyResourceId, date: iso, warnings, shiftedFrom: next.toISOString() }
})
