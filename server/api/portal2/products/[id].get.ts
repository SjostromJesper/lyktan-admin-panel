// Portal 2.0 — one product for the edit page.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'products', 'view')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^\d+$/.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt produkt-id' })

  const data = await shopifyAdminGraphql(`#graphql
    query Portal2Product($id: ID!) {
      product(id: $id) {
        legacyResourceId title handle status vendor tags descriptionHtml
        publishedOnPublication(publicationId: "gid://shopify/Publication/300425347399")
        inStoreOnly: metafield(namespace: "custom", key: "in_store_only") { value }
        collections(first: 10) { nodes { title } }
        media(first: 20) { nodes { ... on MediaImage { id image { url altText } } } }
        variants(first: 20) { nodes { title sku barcode price inventoryQuantity inventoryItem { id tracked unitCost { amount } } } }
        translations(locale: "sv") { key value }
      }
    }
  `, { id: `gid://shopify/Product/${id}` })

  const p = data.product
  if (!p) throw createError({ statusCode: 404, statusMessage: 'Produkten hittades inte' })

  const sv = (key: string) => p.translations?.find((t: any) => t.key === key)?.value ?? null

  return {
    id: p.legacyResourceId,
    title: sv('title') ?? p.title,
    titleEn: p.title,
    handle: p.handle,
    status: p.status,
    vendor: p.vendor,
    tags: p.tags,
    web: Boolean(p.publishedOnPublication),
    storeOnly: p.inStoreOnly?.value === 'true',
    descriptionHtml: sv('body_html') ?? p.descriptionHtml,
    hasSwedishDescription: Boolean(sv('body_html')),
    collections: (p.collections?.nodes ?? []).map((c: any) => c.title),
    images: (p.media?.nodes ?? []).filter((m: any) => m.image).map((m: any) => ({ url: m.image.url, alt: m.image.altText })),
    variants: (p.variants?.nodes ?? []).map((v: any) => ({
      title: v.title === 'Default Title' ? null : v.title,
      sku: v.sku, barcode: v.barcode, price: Math.round(Number(v.price)),
      stock: v.inventoryQuantity, tracked: Boolean(v.inventoryItem?.tracked), inventoryItemId: v.inventoryItem?.id ?? null,
      cost: v.inventoryItem?.unitCost ? Number(v.inventoryItem.unitCost.amount) : null
    })),
    shopifyUrl: portal2AdminUrl(`products/${p.legacyResourceId}`)
  }
})
