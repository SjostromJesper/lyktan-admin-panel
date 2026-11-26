// Creates a ticket event in Shopify: a product tagged "event" with the date/time metafield,
// ticket price and seats as stock. Used by "Nytt event" and by the weekly-event generator.
export const portal2CreateEventProduct = async (input: { title: string, description: string, date: string, time: string, priceKr: number, seats: number, publish: boolean }) => {
  const created = await shopifyAdminGraphql(`#graphql
    mutation Portal2EventCreate($product: ProductCreateInput!) {
      productCreate(product: $product) {
        product { id legacyResourceId variants(first: 1) { nodes { id inventoryItem { id } } } }
        userErrors { message }
      }
    }
  `, {
    product: {
      title: input.title,
      descriptionHtml: descriptionToHtml(input.description),
      status: 'DRAFT',
      tags: ['event'],
      metafields: [{ namespace: 'custom', key: 'date_and_time', type: 'date_time', value: portal2StockholmToIso(input.date, input.time) }]
    }
  })
  const errors = created.productCreate?.userErrors ?? []
  if (errors.length) throw createError({ statusCode: 400, statusMessage: errors.map((e: any) => e.message).join(', ') })

  const product = created.productCreate.product
  const variant = product.variants.nodes[0]
  const warnings: string[] = []

  const updated = await shopifyAdminGraphql(`#graphql
    mutation Portal2EventVariant($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { message } }
    }
  `, { productId: product.id, variants: [{ id: variant.id, price: input.priceKr.toFixed(2), inventoryItem: { tracked: true, requiresShipping: false } }] })
  if (updated.productVariantsBulkUpdate?.userErrors?.length) warnings.push(`Pris kunde inte sättas: ${updated.productVariantsBulkUpdate.userErrors.map((e: any) => e.message).join(', ')}`)

  try {
    await portal2AdjustStock(variant.inventoryItem.id, input.seats)
  } catch (err: any) {
    warnings.push(`Platser kunde inte sättas: ${err?.statusMessage || err?.message}`)
  }

  let published = false
  if (input.publish) {
    try {
      await portal2PublishProduct(product.id)
      published = true
    } catch (err: any) {
      warnings.push(`Publiceringen misslyckades: ${err?.statusMessage || err?.message}`)
    }
  }

  return { gid: product.id as string, productId: product.legacyResourceId as string, inventoryItemId: variant.inventoryItem.id as string, published, warnings }
}
