// Portal 2.0 — "Publicerat på butiklyktan.se": publish an event product to all channels (verified on
// the headless channel) or take it off the site by setting it back to DRAFT.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'events', 'edit')

  const body = (await readBody(event)) ?? {}
  const productId = String(body.productId ?? '')
  if (!/^\d+$/.test(productId)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt event-id' })
  const gid = `gid://shopify/Product/${productId}`

  if (body.publish === true) {
    const check = await shopifyAdminGraphql(`#graphql
      query Portal2EventPub($id: ID!) { product(id: $id) { tags descriptionHtml } }
    `, { id: gid })
    if (!check.product?.tags?.includes('event')) throw createError({ statusCode: 400, statusMessage: 'Produkten är inte ett event' })
    if (!String(check.product.descriptionHtml ?? '').replace(/<[^>]*>/g, '').trim()) throw createError({ statusCode: 400, statusMessage: 'Beskrivning krävs för att publicera' })
    await portal2PublishProduct(gid)
    return { published: true }
  }

  const r = await shopifyAdminGraphql(`#graphql
    mutation Portal2EventUnpublish($input: ProductUpdateInput!) { productUpdate(product: $input) { userErrors { message } } }
  `, { input: { id: gid, status: 'DRAFT' } })
  if (r.productUpdate?.userErrors?.length) throw createError({ statusCode: 502, statusMessage: r.productUpdate.userErrors.map((e: any) => e.message).join(', ') })
  return { published: false }
})
