// Portal 2.0 — produktuppgifter för butiksköp av en Shopify-produkt. Namn, typ, taggar och kollektioner hämtas
// från Shopify när köpet registreras och sparas på köpraden, så att achievements på produkt, kategori, typ eller
// tagg räknar butiksköpet precis som ett webbköp (samma format som webhooken orders/paid sparar).
export type KassaProductInfo = { title: string, productType: string, vendor: string, tags: string[], collections: string[] }

export const portal2LoadKassaProducts = async (ids: string[]): Promise<Map<string, KassaProductInfo>> => {
  const unique = [...new Set(ids)]
  const out = new Map<string, KassaProductInfo>()
  if (!unique.length) return out

  const data: any = await shopifyAdminGraphql(`#graphql
    query Portal2KassaProducts($ids: [ID!]!) {
      nodes(ids: $ids) {
        ... on Product { legacyResourceId title productType vendor tags collections(first: 30) { nodes { handle } } }
      }
    }
  `, { ids: unique.map((id) => `gid://shopify/Product/${id}`) })

  const lower = (list: unknown) => [...new Set((Array.isArray(list) ? list : []).map((v) => String(v ?? '').trim().toLowerCase()).filter(Boolean))]

  for (const node of data.nodes ?? []) {
    if (!node?.legacyResourceId) continue
    out.set(String(node.legacyResourceId), {
      title: String(node.title ?? '').trim(),
      productType: String(node.productType ?? '').trim().toLowerCase(),
      vendor: String(node.vendor ?? '').trim().toLowerCase(),
      tags: lower(node.tags),
      collections: lower((node.collections?.nodes ?? []).map((c: any) => c.handle))
    })
  }

  return out
}
