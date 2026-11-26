// Shared helpers for the Portal 2.0 server routes (server/api/portal2/*).

type Portal2Section = 'webshop_orders' | 'products' | 'scan' | 'kortinkop'
type Portal2User = { isSuperAdmin?: boolean, permissions?: Partial<Record<string, string>> }

export const portal2Allows = (user: Portal2User, section: Portal2Section, min: 'view' | 'edit' = 'view') => {
  if (user.isSuperAdmin) return true
  const level = user.permissions?.[section] ?? 'none'
  return min === 'edit' ? level === 'edit' : level !== 'none'
}

/** Deep link into the Shopify admin, e.g. portal2AdminUrl('orders/1234'). */
export const portal2AdminUrl = (path: string) => {
  const handle = String(process.env.SHOPIFY_STORE_DOMAIN || '')
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/\.myshopify\.com$/, '')

  return `https://admin.shopify.com/store/${handle}/${path}`
}

/** Midnight at the start of today in Stockholm, as an ISO instant. */
export const portal2StartOfStockholmDay = (now = new Date()) => {
  const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit' })
  const [y, m, d] = fmt.format(now).split('-').map(Number)
  // Offset of Stockholm vs UTC at that local date (handles DST).
  const probe = new Date(Date.UTC(y!, m! - 1, d!, 12))
  const offsetHours = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Stockholm', hour: '2-digit', hour12: false }).format(probe)) - 12
  return new Date(Date.UTC(y!, m! - 1, d!, -offsetHours)).toISOString()
}

export const portal2IdFromGid = (gid: string) => gid.split('/').pop() ?? gid

// --- Writes (phase 2) ----------------------------------------------------------

const PORTAL2_LOCATION_NAME = 'Butik Lyktan'
export const PORTAL2_HEADLESS_PUBLICATION = 'Butik Lyktan Headless'

type StockLevel = { locationId: string, locationName: string, available: number }

/** The shop's own location: "Butik Lyktan", falling back to the first one. */
export const portal2Location = async () => {
  const data = await shopifyAdminGraphql(`#graphql
    query Portal2Locations { locations(first: 10) { nodes { id name isActive } } }
  `)
  const nodes = (data.locations?.nodes ?? []).filter((l: any) => l.isActive) as { id: string, name: string }[]
  const location = nodes.find((l) => l.name === PORTAL2_LOCATION_NAME) ?? nodes[0]

  if (!location) throw createError({ statusCode: 500, statusMessage: 'Hittade ingen lagerplats i Shopify' })
  return location
}

const readLevels = async (inventoryItemId: string): Promise<StockLevel[]> => {
  const data = await shopifyAdminGraphql(`#graphql
    query Portal2Levels($id: ID!) {
      inventoryItem(id: $id) {
        inventoryLevels(first: 10) {
          nodes { location { id name } quantities(names: ["available"]) { quantity } }
        }
      }
    }
  `, { id: inventoryItemId })

  if (!data.inventoryItem) throw createError({ statusCode: 404, statusMessage: 'Varianten hittades inte' })

  return (data.inventoryItem.inventoryLevels?.nodes ?? []).map((n: any) => ({
    locationId: n.location.id,
    locationName: n.location.name,
    available: n.quantities?.[0]?.quantity ?? 0
  }))
}

/**
 * Changes stock by a delta (never an absolute value, so a webshop sale in the
 * same second isn't overwritten). Increases go to "Butik Lyktan"; decreases
 * are taken from there first and then from any other location that has
 * stock, and are refused rather than driving the total below zero.
 * Returns the new total across locations.
 */
export const portal2AdjustStock = async (inventoryItemId: string, delta: number) => {
  const shop = await portal2Location()
  const levels = await readLevels(inventoryItemId)
  const total = levels.reduce((sum, l) => sum + l.available, 0)

  if (total + delta < 0) {
    throw createError({ statusCode: 409, statusMessage: `Lagret är bara ${total} st – kan inte minska med ${-delta}` })
  }

  const changes: { inventoryItemId: string, locationId: string, delta: number }[] = []

  if (delta > 0) {
    if (!levels.some((l) => l.locationId === shop.id)) {
      const activate = await shopifyAdminGraphql(`#graphql
        mutation Portal2Activate($id: ID!, $locationId: ID!) {
          inventoryActivate(inventoryItemId: $id, locationId: $locationId) { userErrors { message } }
        }
      `, { id: inventoryItemId, locationId: shop.id })
      const errors = activate.inventoryActivate?.userErrors ?? []
      if (errors.length) throw createError({ statusCode: 502, statusMessage: errors.map((e: any) => e.message).join(', ') })
    }
    changes.push({ inventoryItemId, locationId: shop.id, delta })
  } else {
    let remaining = -delta
    const ordered = [...levels].sort((a, b) => Number(b.locationId === shop.id) - Number(a.locationId === shop.id))
    for (const level of ordered) {
      if (!remaining) break
      const take = Math.min(level.available, remaining)
      if (take > 0) {
        changes.push({ inventoryItemId, locationId: level.locationId, delta: -take })
        remaining -= take
      }
    }
  }

  const data = await shopifyAdminGraphql(`#graphql
    mutation Portal2Adjust($input: InventoryAdjustQuantitiesInput!) {
      inventoryAdjustQuantities(input: $input) { userErrors { message } }
    }
  `, { input: { name: 'available', reason: 'correction', changes } })

  const errors = data.inventoryAdjustQuantities?.userErrors ?? []
  if (errors.length) throw createError({ statusCode: 502, statusMessage: errors.map((e: any) => e.message).join(', ') })

  return total + delta
}

/**
 * Sets the product ACTIVE, publishes it to every sales channel and verifies
 * that it really is live on "Butik Lyktan Headless" — the storefront reads
 * from that channel, so a product missing there is invisible on the site.
 */
export const portal2PublishProduct = async (productGid: string) => {
  const pubData = await shopifyAdminGraphql(`#graphql
    query Portal2Publications { publications(first: 20) { nodes { id name } } }
  `)
  const publications = (pubData.publications?.nodes ?? []) as { id: string, name: string }[]
  const headless = publications.find((p) => p.name === PORTAL2_HEADLESS_PUBLICATION)

  if (!headless) throw createError({ statusCode: 500, statusMessage: `Säljkanalen "${PORTAL2_HEADLESS_PUBLICATION}" hittades inte` })

  const activate = await shopifyAdminGraphql(`#graphql
    mutation Portal2Activate($input: ProductUpdateInput!) {
      productUpdate(product: $input) { userErrors { message } }
    }
  `, { input: { id: productGid, status: 'ACTIVE' } })
  const activateErrors = activate.productUpdate?.userErrors ?? []
  if (activateErrors.length) throw createError({ statusCode: 502, statusMessage: activateErrors.map((e: any) => e.message).join(', ') })

  const publish = await shopifyAdminGraphql(`#graphql
    mutation Portal2Publish($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { message } }
    }
  `, { id: productGid, input: publications.map((p) => ({ publicationId: p.id })) })
  const publishErrors = publish.publishablePublish?.userErrors ?? []
  if (publishErrors.length) throw createError({ statusCode: 502, statusMessage: publishErrors.map((e: any) => e.message).join(', ') })

  const verify = await shopifyAdminGraphql(`#graphql
    query Portal2Verify($id: ID!) {
      product(id: $id) { status resourcePublicationsV2(first: 20) { nodes { isPublished publication { id } } } }
    }
  `, { id: productGid })
  const live = new Set<string>(
    (verify.product?.resourcePublicationsV2?.nodes ?? []).filter((n: any) => n.isPublished).map((n: any) => n.publication.id)
  )
  const missing = publications.filter((p) => !live.has(p.id)).map((p) => p.name)

  if (verify.product?.status !== 'ACTIVE' || !live.has(headless.id)) {
    throw createError({ statusCode: 502, statusMessage: `Publiceringen gick inte igenom (saknas i: ${missing.join(', ') || PORTAL2_HEADLESS_PUBLICATION})` })
  }

  return { status: 'ACTIVE' as const, channels: publications.map((p) => p.name), missing }
}

/** Swedish text → English (Shopify's primary language) via Claude. Null on failure. */
export const portal2TranslateToEnglish = async (swedish: string): Promise<string | null> => {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey || !swedish.trim()) return null

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: 'claude-sonnet-5',
        max_tokens: 800,
        system: 'You translate Swedish product descriptions for a game shop into natural English. Keep paragraph breaks (blank lines), keep game and product names untranslated, add nothing and omit nothing. Output only the translation as plain text.',
        messages: [{ role: 'user', content: swedish }]
      })
    })
    const result = await response.json()
    if (!response.ok) return null

    const text = (result.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('').trim()
    return text || null
  } catch {
    return null
  }
}

/** Saves the Swedish title/description as "sv" translations of a product. */
export const portal2RegisterSwedish = async (productGid: string, title: string, descriptionHtml: string) => {
  const data = await shopifyAdminGraphql(`#graphql
    query Portal2Digests($id: ID!) {
      translatableResource(resourceId: $id) { translatableContent { key digest } }
    }
  `, { id: productGid })
  const digest = (key: string) => data.translatableResource?.translatableContent?.find((c: any) => c.key === key)?.digest as string | undefined

  const translations = [
    { key: 'title', value: title },
    { key: 'body_html', value: descriptionHtml }
  ]
    .filter((t) => digest(t.key))
    .map((t) => ({ locale: 'sv', key: t.key, value: t.value, translatableContentDigest: digest(t.key)! }))

  if (!translations.length) throw new Error('Inget att översätta')

  const result = await shopifyAdminGraphql(`#graphql
    mutation Portal2Translate($id: ID!, $translations: [TranslationInput!]!) {
      translationsRegister(resourceId: $id, translations: $translations) { userErrors { message } }
    }
  `, { id: productGid, translations })
  const errors = result.translationsRegister?.userErrors ?? []
  if (errors.length) throw new Error(errors.map((e: any) => e.message).join(', '))
}

/** Category button → Shopify collection. */
export const portal2CollectionFor = (category: string): string | null => ({
  Brädspel: 'gid://shopify/Collection/684047761735',
  Miniatyrspel: 'gid://shopify/Collection/684047728967',
  Rollspel: 'gid://shopify/Collection/684047794503',
  Tillbehör: 'gid://shopify/Collection/684047827271'
} as Record<string, string>)[category] ?? null

/** Saves Swedish text for the given product fields as "sv" translations. */
export const portal2SaveSwedish = async (productGid: string, values: { title?: string, body_html?: string }) => {
  const data = await shopifyAdminGraphql(`#graphql
    query Portal2Digests2($id: ID!) {
      translatableResource(resourceId: $id) { translatableContent { key digest } }
    }
  `, { id: productGid })
  const digest = (key: string) => data.translatableResource?.translatableContent?.find((c: any) => c.key === key)?.digest as string | undefined

  const translations = Object.entries(values)
    .filter(([key, value]) => value !== undefined && digest(key))
    .map(([key, value]) => ({ locale: 'sv', key, value: value as string, translatableContentDigest: digest(key)! }))

  if (!translations.length) return

  const result = await shopifyAdminGraphql(`#graphql
    mutation Portal2SaveSv($id: ID!, $translations: [TranslationInput!]!) {
      translationsRegister(resourceId: $id, translations: $translations) { userErrors { message } }
    }
  `, { id: productGid, translations })
  const errors = result.translationsRegister?.userErrors ?? []
  if (errors.length) throw createError({ statusCode: 502, statusMessage: errors.map((e: any) => e.message).join(', ') })
}

/** Stockholm wall-clock date + "HH:MM" → UTC ISO instant (handles DST). */
export const portal2StockholmToIso = (date: string, time: string) => {
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  const guess = new Date(Date.UTC(y!, m! - 1, d!, hh!, mm!))
  const asStockholm = new Date(guess.toLocaleString('en-US', { timeZone: 'Europe/Stockholm' }))
  const asUtc = new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }))
  return new Date(guess.getTime() - (asStockholm.getTime() - asUtc.getTime())).toISOString()
}
