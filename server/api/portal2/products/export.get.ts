// Alla produkter (en rad per variant) som underlag till CSV-filen. Hämtas färskt från Shopify.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'products', 'view')
  setHeader(event, 'cache-control', 'no-store')

  const variants: ExportVariant[] = []
  let after: string | null = null

  for (let page = 0; page < 100; page++) {
    const data: any = await shopifyAdminGraphql(`#graphql
      query Portal2ProductExport($after: String) {
        productVariants(first: 100, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes {
            title
            sku
            barcode
            price
            inventoryQuantity
            product { title handle status vendor productType tags }
          }
        }
      }
    `, { after })

    variants.push(...(data.productVariants?.nodes ?? []))

    if (!data.productVariants?.pageInfo?.hasNextPage) {
      return { csv: portal2ProductCsv(variants), rows: variants.length }
    }

    after = data.productVariants.pageInfo.endCursor
  }

  // Hellre ett fel än en fil som tyst saknar produkter.
  throw createError({ statusCode: 500, statusMessage: 'För många produkter för en export' })
})
