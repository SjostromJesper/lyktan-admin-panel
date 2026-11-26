// Portal 2.0 — "Endast i butik": produkten syns i webshopen med pris och bild men går inte att köpa online.
// Flaggan är Shopify-metafältet custom.in_store_only (boolean), samma som kundsajten och den gamla adminen läser.
// På = metafältet sätts till true. Av = metafältet tas bort (så produkten ser ut som alla andra).
export const portal2SetStoreOnly = async (productGid: string, on: boolean): Promise<void> => {
  if (on) {
    const r = await shopifyAdminGraphql(`#graphql
      mutation Portal2StoreOnlyOn($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) { userErrors { message } }
      }
    `, { metafields: [{ ownerId: productGid, namespace: 'custom', key: 'in_store_only', type: 'boolean', value: 'true' }] })
    const errors = r.metafieldsSet?.userErrors ?? []
    if (errors.length) throw new Error(errors.map((e: any) => e.message).join(', '))
    return
  }

  const r = await shopifyAdminGraphql(`#graphql
    mutation Portal2StoreOnlyOff($metafields: [MetafieldIdentifierInput!]!) {
      metafieldsDelete(metafields: $metafields) { userErrors { message } }
    }
  `, { metafields: [{ ownerId: productGid, namespace: 'custom', key: 'in_store_only' }] })
  const errors = r.metafieldsDelete?.userErrors ?? []
  if (errors.length) throw new Error(errors.map((e: any) => e.message).join(', '))
}
