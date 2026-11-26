// Portal 2.0 — product catalog read model. Shopify's products query can sort
// on title/created/updated/inventory but NOT on price, so the whole catalog is
// fetched (paged) and cached here; filtering, sorting and paging happen in code.
// The cache lives per server instance and expires after a minute. Webhooks
// (products/*, inventory_levels/update) can replace the TTL in phase 2.

export type CatalogProduct = {
  id: string
  gid: string
  title: string
  handle: string
  status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED'
  vendor: string
  productType: string
  tags: string[]
  stock: number
  price: number
  imageUrl: string | null
  skus: string[]
  barcodes: string[]
  web: boolean
  storeOnly: boolean
  created: string
  updated: string
}

const HEADLESS_PUBLICATION_GID = 'gid://shopify/Publication/300425347399'
const TTL_MS = 60_000

let cache: { products: CatalogProduct[], expiresAt: number } | null = null

export const portal2LoadCatalog = async (force = false): Promise<CatalogProduct[]> => {
  if (!force && cache && Date.now() < cache.expiresAt) return cache.products

  const products: CatalogProduct[] = []
  let after: string | null = null

  for (let page = 0; page < 40; page++) {
    const data: any = await shopifyAdminGraphql(`#graphql
      query Portal2Catalog($after: String) {
        products(first: 50, after: $after, sortKey: UPDATED_AT, reverse: true) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id
            legacyResourceId
            title
            handle
            status
            vendor
            productType
            tags
            totalInventory
            createdAt
            updatedAt
            featuredImage { url }
            priceRangeV2 { minVariantPrice { amount } }
            publishedOnPublication(publicationId: "${HEADLESS_PUBLICATION_GID}")
            inStoreOnly: metafield(namespace: "custom", key: "in_store_only") { value }
            variants(first: 25) { nodes { sku barcode } }
          }
        }
      }
    `, { after })

    for (const p of data.products?.nodes ?? []) {
      products.push({
        id: p.legacyResourceId,
        gid: p.id,
        title: p.title,
        handle: p.handle,
        status: p.status,
        vendor: p.vendor ?? '',
        productType: String(p.productType ?? '').trim(),
        tags: p.tags ?? [],
        stock: p.totalInventory ?? 0,
        price: Math.round(Number(p.priceRangeV2?.minVariantPrice?.amount ?? 0)),
        imageUrl: p.featuredImage?.url ?? null,
        skus: (p.variants?.nodes ?? []).map((v: any) => v.sku).filter(Boolean),
        barcodes: (p.variants?.nodes ?? []).map((v: any) => v.barcode).filter(Boolean),
        web: Boolean(p.publishedOnPublication),
        storeOnly: p.inStoreOnly?.value === 'true',
        created: p.createdAt,
        updated: p.updatedAt
      })
    }

    if (!data.products?.pageInfo?.hasNextPage) break
    after = data.products.pageInfo.endCursor
  }

  cache = { products, expiresAt: Date.now() + TTL_MS }
  return products
}

/**
 * Flik för en produkt i produktlistan. Event är en tagg (inte en produkttyp) och går före typen, så att varje produkt
 * hör till exakt en flik. Utan produkttyp hamnar produkten under "Övrigt". Nya produkttyper får en flik av sig själva.
 */
export const portal2CategoryOf = (p: Pick<CatalogProduct, 'tags' | 'productType'>): { key: string, label: string } => {
  if (p.tags.some((t) => t.toLowerCase() === 'event')) return { key: 'event', label: 'Event' }
  const type = p.productType.trim()
  if (!type) return { key: 'ovrigt', label: 'Övrigt' }
  return { key: type.toLowerCase(), label: type }
}

/** Drop the cached catalog so the next read reflects a write we just made. */
export const portal2InvalidateCatalog = () => {
  cache = null
}
