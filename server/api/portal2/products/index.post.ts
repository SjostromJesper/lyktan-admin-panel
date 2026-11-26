// Portal 2.0 — create a product. Shopify's primary language is English, so
// the product is created with an English description (translated from the
// Swedish text by Claude) and the Swedish text is saved as the "sv"
// translation. status=DRAFT only saves; publish=true also publishes to every
// sales channel and verifies the headless channel.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'products', 'edit')

  const parts = await readMultipartFormData(event)
  if (!parts) throw createError({ statusCode: 400, statusMessage: 'Ogiltig data' })

  const field = (name: string) => parts.find((p) => p.name === name && !p.filename)?.data?.toString('utf-8') ?? ''
  const fields = (name: string) => parts.filter((p) => p.name === name && !p.filename).map((p) => p.data.toString('utf-8'))
  const imageFiles = parts.filter((p) => p.name === 'images' && p.filename)
  const imageUrls = fields('imageUrls').map((u) => u.trim()).filter((u) => /^https:\/\//i.test(u))

  const title = field('title').trim()
  const descriptionSv = field('description').trim()
  const category = field('category').trim()
  const ean = field('ean').replace(/\s+/g, '')
  const priceKr = Number(field('priceKr'))
  const purchaseKr = field('purchaseKr').trim() ? Number(field('purchaseKr')) : null
  const stock = Number(field('stock') || '0')
  const publish = field('publish') === 'true'
  const storeOnly = field('storeOnly') === 'true'

  if (!title) throw createError({ statusCode: 400, statusMessage: 'Namn saknas' })
  if (!Number.isFinite(priceKr) || priceKr <= 0) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt pris' })
  if (!Number.isInteger(stock) || stock < 0) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt lagerantal' })
  if (purchaseKr !== null && (!Number.isFinite(purchaseKr) || purchaseKr < 0)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt inköpspris' })
  if (ean && !/^\d{8,14}$/.test(ean)) throw createError({ statusCode: 400, statusMessage: 'EAN ska vara 8–14 siffror' })

  const collectionId = portal2CollectionFor(category)
  if (!collectionId) throw createError({ statusCode: 400, statusMessage: 'Välj kategori' })

  if (publish && !(imageFiles.length || imageUrls.length)) throw createError({ statusCode: 400, statusMessage: 'Minst en bild krävs för att publicera' })
  if (publish && !descriptionSv) throw createError({ statusCode: 400, statusMessage: 'Svensk beskrivning krävs för att publicera' })

  // Uploaded files go through Shopify's staged uploads; pasted links are fetched by Shopify itself.
  const media: { originalSource: string, mediaContentType: 'IMAGE', alt: string }[] = imageUrls.map((url) => ({ originalSource: url, mediaContentType: 'IMAGE', alt: title }))

  if (imageFiles.length) {
    const staged = await shopifyAdminGraphql(`#graphql
      mutation Portal2Staged($input: [StagedUploadInput!]!) {
        stagedUploadsCreate(input: $input) {
          stagedTargets { url resourceUrl parameters { name value } }
          userErrors { message }
        }
      }
    `, {
      input: imageFiles.map((f) => ({ resource: 'IMAGE', filename: f.filename, mimeType: f.type || 'image/jpeg', fileSize: String(f.data.length), httpMethod: 'POST' }))
    })
    const stagedErrors = staged.stagedUploadsCreate?.userErrors ?? []
    if (stagedErrors.length) throw createError({ statusCode: 400, statusMessage: stagedErrors.map((e: any) => e.message).join(', ') })

    const targets = staged.stagedUploadsCreate?.stagedTargets ?? []
    for (let i = 0; i < targets.length; i++) {
      const form = new FormData()
      for (const p of targets[i].parameters) form.append(p.name, p.value)
      form.append('file', new Blob([imageFiles[i]!.data], { type: imageFiles[i]!.type || 'application/octet-stream' }), imageFiles[i]!.filename)
      const upload = await fetch(targets[i].url, { method: 'POST', body: form })
      if (!upload.ok) throw createError({ statusCode: 502, statusMessage: `Kunde inte ladda upp bilden "${imageFiles[i]!.filename}"` })
      media.push({ originalSource: targets[i].resourceUrl, mediaContentType: 'IMAGE', alt: title })
    }
  }

  const warnings: string[] = []

  // English primary text; if the translation fails, fall back to the Swedish text so the product isn't empty.
  let descriptionEn: string | null = null
  if (descriptionSv) {
    descriptionEn = await portal2TranslateToEnglish(descriptionSv)
    if (!descriptionEn) warnings.push('Engelsk text kunde inte skapas automatiskt – svenska används som grundtext i Shopify.')
  }
  const primaryHtml = descriptionToHtml(descriptionEn ?? descriptionSv)
  const swedishHtml = descriptionToHtml(descriptionSv)

  const created = await shopifyAdminGraphql(`#graphql
    mutation Portal2Create($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
      productCreate(product: $product, media: $media) {
        product { id handle variants(first: 1) { nodes { id inventoryItem { id } } } }
        userErrors { message }
      }
    }
  `, {
    product: { title, descriptionHtml: primaryHtml, status: 'DRAFT', collectionsToJoin: [collectionId] },
    media: media.length ? media : undefined
  })
  const createErrors = created.productCreate?.userErrors ?? []
  if (createErrors.length) throw createError({ statusCode: 400, statusMessage: createErrors.map((e: any) => e.message).join(', ') })

  const product = created.productCreate?.product
  if (!product) throw createError({ statusCode: 500, statusMessage: 'Produkten kunde inte skapas' })

  // From here the product exists in Shopify — problems become warnings with a link to finish there.
  const variant = product.variants?.nodes?.[0]
  const inventoryItemId: string | undefined = variant?.inventoryItem?.id

  try {
    const inventoryItem: Record<string, unknown> = { tracked: true }
    if (purchaseKr !== null) inventoryItem.cost = purchaseKr.toFixed(2)

    const updated = await shopifyAdminGraphql(`#graphql
      mutation Portal2Variant($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
        productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { message } }
      }
    `, {
      productId: product.id,
      variants: [{ id: variant.id, price: priceKr.toFixed(2), ...(ean ? { barcode: ean } : {}), inventoryItem }]
    })
    const errors = updated.productVariantsBulkUpdate?.userErrors ?? []
    if (errors.length) warnings.push(`Pris kunde inte sättas: ${errors.map((e: any) => e.message).join(', ')}`)
  } catch (err: any) {
    warnings.push(`Pris kunde inte sättas: ${err?.statusMessage || err?.message}`)
  }

  if (inventoryItemId && stock > 0) {
    try {
      await portal2AdjustStock(inventoryItemId, stock)
    } catch (err: any) {
      warnings.push(`Lagerantal kunde inte sättas: ${err?.statusMessage || err?.message}`)
    }
  }

  if (descriptionSv || title) {
    try {
      await portal2RegisterSwedish(product.id, title, swedishHtml)
    } catch (err: any) {
      warnings.push(`Svensk översättning kunde inte sparas: ${err?.message}`)
    }
  }

  if (storeOnly) {
    try {
      await portal2SetStoreOnly(product.id, true)
    } catch (err: any) {
      warnings.push(`"Endast i butik" kunde inte sättas: ${err?.message}`)
    }
  }

  let published = false
  let publishError: string | null = null

  if (publish) {
    try {
      await portal2PublishProduct(product.id)
      published = true
    } catch (err: any) {
      publishError = err?.statusMessage || err?.message || 'Publiceringen misslyckades'
    }
  }

  setResponseStatus(event, 201)

  return {
    product: {
      id: portal2IdFromGid(product.id),
      gid: product.id as string,
      handle: product.handle as string,
      adminUrl: portal2AdminUrl(`products/${portal2IdFromGid(product.id)}`)
    },
    status: published ? 'ACTIVE' : 'DRAFT',
    published,
    publishError,
    warnings
  }
})
