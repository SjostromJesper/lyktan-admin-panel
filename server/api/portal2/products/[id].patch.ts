// Portal 2.0 — save edits to one product. Swedish title/description go to the "sv"
// translation when the product has one (Shopify's primary language is English); otherwise
// they replace the primary text, which is what the shop shows. Price/EAN/cost apply to
// single-variant products.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'products', 'edit')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^\d+$/.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt produkt-id' })
  const gid = `gid://shopify/Product/${id}`
  const body = (await readBody(event)) ?? {}

  const current = await shopifyAdminGraphql(`#graphql
    query Portal2EditCurrent($id: ID!) {
      product(id: $id) {
        status
        variants(first: 5) { nodes { id } }
        translations(locale: "sv") { key }
      }
    }
  `, { id: gid })

  if (!current.product) throw createError({ statusCode: 404, statusMessage: 'Produkten hittades inte' })

  const hasSv = (key: string) => current.product.translations?.some((t: any) => t.key === key)
  const warnings: string[] = []

  const productInput: Record<string, unknown> = { id: gid }
  const sv: { title?: string, body_html?: string } = {}

  if (typeof body.title === 'string') {
    const title = body.title.trim()
    if (!title) throw createError({ statusCode: 400, statusMessage: 'Namn saknas' })
    if (hasSv('title')) sv.title = title
    else productInput.title = title
  }

  if (typeof body.description === 'string') {
    const html = descriptionToHtml(body.description.trim())
    if (hasSv('body_html')) sv.body_html = html
    else productInput.descriptionHtml = html
  }

  if (Array.isArray(body.tags)) productInput.tags = body.tags.map((t: unknown) => String(t).trim()).filter(Boolean).slice(0, 250)
  if (typeof body.vendor === 'string') productInput.vendor = body.vendor.trim()

  if (typeof body.status === 'string') {
    if (!['ACTIVE', 'DRAFT', 'ARCHIVED'].includes(body.status)) throw createError({ statusCode: 400, statusMessage: 'Ogiltig status' })
    productInput.status = body.status
  }

  if (Object.keys(productInput).length > 1) {
    const r = await shopifyAdminGraphql(`#graphql
      mutation Portal2EditProduct($input: ProductUpdateInput!) { productUpdate(product: $input) { userErrors { message } } }
    `, { input: productInput })
    const errors = r.productUpdate?.userErrors ?? []
    if (errors.length) throw createError({ statusCode: 400, statusMessage: errors.map((e: any) => e.message).join(', ') })
  }

  if (Object.keys(sv).length) await portal2SaveSwedish(gid, sv)

  if (typeof body.storeOnly === 'boolean') {
    try {
      await portal2SetStoreOnly(gid, body.storeOnly)
    } catch (err: any) {
      throw createError({ statusCode: 400, statusMessage: `"Endast i butik" kunde inte sparas: ${err?.message}` })
    }
  }

  const wantsVariant = ['price', 'barcode', 'cost'].some((k) => body[k] !== undefined)
  if (wantsVariant) {
    const variants = current.product.variants?.nodes ?? []
    if (variants.length !== 1) {
      warnings.push('Pris, EAN och inköpspris ändras bara på produkter med en variant – ändra övriga i Shopify.')
    } else {
      const input: Record<string, unknown> = { id: variants[0].id }
      if (body.price !== undefined) {
        const price = Number(body.price)
        if (!Number.isFinite(price) || price < 0) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt pris' })
        input.price = price.toFixed(2)
      }
      if (body.barcode !== undefined) input.barcode = String(body.barcode ?? '').replace(/\s+/g, '')
      if (body.cost !== undefined && body.cost !== null && body.cost !== '') {
        const cost = Number(body.cost)
        if (!Number.isFinite(cost) || cost < 0) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt inköpspris' })
        input.inventoryItem = { cost: cost.toFixed(2) }
      }
      const r = await shopifyAdminGraphql(`#graphql
        mutation Portal2EditVariant($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
          productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { message } }
        }
      `, { productId: gid, variants: [input] })
      const errors = r.productVariantsBulkUpdate?.userErrors ?? []
      if (errors.length) throw createError({ statusCode: 400, statusMessage: errors.map((e: any) => e.message).join(', ') })
    }
  }

  portal2InvalidateCatalog()
  return { ok: true, warnings }
})
