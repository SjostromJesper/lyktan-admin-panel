// Portal 2.0 — the "Idag" tiles: low stock, draft products and today's
// webshop sales. Read-only. Each block is only returned when the user may
// see it (webshop_orders for sales, products for stock/drafts).

export default defineEventHandler(async (event) => {
  const user = await requireAdminSession(event)
  const canOrders = portal2Allows(user, 'webshop_orders')
  const canProducts = portal2Allows(user, 'products')

  if (!canOrders && !canProducts) {
    throw createError({ statusCode: 403, statusMessage: 'Du har inte behörighet till den här delen' })
  }

  const since = portal2StartOfStockholmDay()

  const [salesData, stockData, draftData] = await Promise.all([
    canOrders
      ? shopifyAdminGraphql(`#graphql
          query Portal2SalesToday($query: String!) {
            orders(first: 100, query: $query) {
              nodes { cancelledAt totalPriceSet { shopMoney { amount } } }
            }
          }
        `, { query: `financial_status:paid created_at:>=${since}` })
      : null,
    canProducts
      ? shopifyAdminGraphql(`#graphql
          query Portal2LowStock {
            productVariants(first: 250, query: "inventory_quantity:<=2 product_status:active") {
              nodes {
                id
                displayName
                inventoryQuantity
                inventoryItem { id tracked }
                product { id tags }
              }
            }
          }
        `)
      : null,
    canProducts
      ? shopifyAdminGraphql(`#graphql
          query Portal2Drafts {
            products(first: 50, query: "status:draft", sortKey: UPDATED_AT, reverse: true) {
              nodes {
                id
                title
                legacyResourceId
                descriptionHtml
                featuredImage { url }
                priceRangeV2 { minVariantPrice { amount } }
              }
            }
          }
        `)
      : null
  ])

  const sales = salesData
    ? {
        count: (salesData.orders?.nodes ?? []).filter((o: any) => !o.cancelledAt).length,
        totalKr: Math.round((salesData.orders?.nodes ?? [])
          .filter((o: any) => !o.cancelledAt)
          .reduce((sum: number, o: any) => sum + Number(o.totalPriceSet.shopMoney.amount), 0))
      }
    : null

  // Singles (tag "single") and event tickets are tracked at 0–2 by nature, so
  // they would drown the list; untracked variants have no meaningful stock.
  const lowStock = stockData
    ? (stockData.productVariants?.nodes ?? [])
        .filter((v: any) => v.inventoryItem?.tracked && v.inventoryQuantity <= 2)
        .filter((v: any) => !(v.product?.tags ?? []).some((t: string) => t === 'single' || t === 'event'))
        .map((v: any) => ({
          variantId: v.id,
          inventoryItemId: v.inventoryItem.id,
          name: String(v.displayName).replace(/ - Default Title$/, ''),
          quantity: v.inventoryQuantity as number
        }))
        .sort((a: any, b: any) => a.quantity - b.quantity || a.name.localeCompare(b.name, 'sv'))
    : null

  const drafts = draftData
    ? (draftData.products?.nodes ?? []).map((p: any) => {
        const missing: string[] = []
        if (!p.featuredImage) missing.push('bild')
        if (!Number(p.priceRangeV2?.minVariantPrice?.amount)) missing.push('pris')
        if (!String(p.descriptionHtml ?? '').replace(/<[^>]*>/g, '').trim()) missing.push('beskrivning')

        return {
          id: p.legacyResourceId,
          title: p.title,
          info: missing.length ? `Saknar ${missing.join(', ')}` : 'Klar – väntar på din koll',
          ready: missing.length === 0,
          shopifyUrl: portal2AdminUrl(`products/${p.legacyResourceId}`)
        }
      })
    : null

  return { sales, lowStock, drafts }
})
