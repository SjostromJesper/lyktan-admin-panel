// Portal 2.0 — publish a saved draft: ACTIVE + all sales channels, then verify the headless channel.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'products', 'edit')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^\d+$/.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt produkt-id' })
  const gid = `gid://shopify/Product/${id}`

  const data = await shopifyAdminGraphql(`#graphql
    query Portal2PublishCheck($id: ID!) {
      product(id: $id) { title descriptionHtml media(first: 1) { nodes { id } } }
    }
  `, { id: gid })

  if (!data.product) throw createError({ statusCode: 404, statusMessage: 'Produkten hittades inte' })
  if (!data.product.media?.nodes?.length) throw createError({ statusCode: 400, statusMessage: 'Minst en bild krävs för att publicera' })
  if (!String(data.product.descriptionHtml ?? '').replace(/<[^>]*>/g, '').trim()) throw createError({ statusCode: 400, statusMessage: 'Beskrivning krävs för att publicera' })

  const result = await portal2PublishProduct(gid)

  return { published: true, ...result }
})
