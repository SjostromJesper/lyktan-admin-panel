// Portal 2.0 — kategorier att välja bland för "köp X av en produkt/kategori": kollektioner, produkttyper och taggar.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'view')

  const data: any = await shopifyAdminGraphql(`{
    collections(first: 100) { nodes { handle title } }
    productTypes(first: 250) { edges { node } }
    productTags(first: 250) { edges { node } }
  }`)

  return {
    collections: (data.collections?.nodes ?? []).map((c: any) => ({ handle: c.handle, title: c.title })),
    productTypes: (data.productTypes?.edges ?? []).map((e: any) => e.node).filter(Boolean),
    tags: (data.productTags?.edges ?? []).map((e: any) => e.node).filter(Boolean)
  }
})
