// Portal 2.0 — mass actions on selected products. Two steps by design:
//   { ids, action, value }                → preview only (what would change), nothing is written
//   { ids, action, value, confirm: true } → applies it
// Actions: tag (add a tag), status (ACTIVE|DRAFT|ARCHIVED), pricePct (±%), publish (to all channels),
// storeOnly (value on|off: sold in the store only, still visible in the web shop).
const ACTIONS = ['tag', 'status', 'pricePct', 'publish', 'storeOnly']
const STATUSES = ['ACTIVE', 'DRAFT', 'ARCHIVED']

type Plan = { id: string, title: string, before: string, after: string, skip?: string }

export default defineEventHandler(async (event) => {
  await requireAccess(event, 'products', 'edit')

  const body = (await readBody(event)) ?? {}
  const ids: string[] = Array.isArray(body.ids) ? [...new Set(body.ids.map(String))].filter((i) => /^\d+$/.test(i)) : []
  const action = String(body.action ?? '')
  const value = String(body.value ?? '').trim()
  const confirm = body.confirm === true

  if (!ids.length || ids.length > 100) throw createError({ statusCode: 400, statusMessage: 'Välj 1–100 produkter' })
  if (!ACTIONS.includes(action)) throw createError({ statusCode: 400, statusMessage: 'Okänd åtgärd' })
  if (action === 'tag' && (!value || value.length > 40 || /[,]/.test(value))) throw createError({ statusCode: 400, statusMessage: 'Ange en tagg (högst 40 tecken, utan komma)' })
  if (action === 'status' && !STATUSES.includes(value)) throw createError({ statusCode: 400, statusMessage: 'Ogiltig status' })

  if (action === 'storeOnly' && !['on', 'off'].includes(value)) throw createError({ statusCode: 400, statusMessage: 'Välj på eller av' })

  const pct = Number(value)
  if (action === 'pricePct' && (!Number.isFinite(pct) || pct === 0 || pct < -90 || pct > 200)) {
    throw createError({ statusCode: 400, statusMessage: 'Procenten ska vara mellan −90 och +200 (och inte 0)' })
  }

  const catalog = await portal2LoadCatalog(true)
  const byId = new Map(catalog.map((p) => [p.id, p]))
  const missing = ids.filter((id) => !byId.has(id))
  if (missing.length) throw createError({ statusCode: 404, statusMessage: `Produkter hittades inte: ${missing.join(', ')}` })

  const statusLabel = (s: string) => (s === 'ACTIVE' ? 'Aktiv' : s === 'DRAFT' ? 'Utkast' : 'Arkiverad')

  const plans: Plan[] = ids.map((id) => {
    const p = byId.get(id)!
    if (action === 'tag') return { id, title: p.title, before: p.tags.join(', ') || '–', after: [...p.tags, value].join(', '), skip: p.tags.includes(value) ? 'Har redan taggen' : undefined }
    if (action === 'status') return { id, title: p.title, before: statusLabel(p.status), after: statusLabel(value), skip: p.status === value ? 'Har redan den statusen' : undefined }
    if (action === 'pricePct') return { id, title: p.title, before: `${p.price} kr`, after: `${Math.round(p.price * (1 + pct / 100))} kr`, skip: p.price <= 0 ? 'Saknar pris' : undefined }
    if (action === 'storeOnly') {
      const on = value === 'on'
      return { id, title: p.title, before: p.storeOnly ? 'Bara i butik' : 'Går att köpa online', after: on ? 'Bara i butik' : 'Går att köpa online', skip: p.storeOnly === on ? (on ? 'Är redan bara i butik' : 'Går redan att köpa online') : undefined }
    }
    return { id, title: p.title, before: p.web && p.status === 'ACTIVE' ? 'Syns i webshop' : 'Syns inte', after: 'Syns i webshop', skip: p.web && p.status === 'ACTIVE' ? 'Syns redan' : undefined }
  })

  if (!confirm) return { applied: false, plans }

  const results: { id: string, title: string, ok: boolean, message?: string }[] = []

  for (const plan of plans) {
    if (plan.skip) {
      results.push({ id: plan.id, title: plan.title, ok: true, message: plan.skip })
      continue
    }

    const gid = byId.get(plan.id)!.gid
    try {
      if (action === 'tag') {
        const r = await shopifyAdminGraphql(`#graphql
          mutation Portal2TagsAdd($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { userErrors { message } } }
        `, { id: gid, tags: [value] })
        if (r.tagsAdd?.userErrors?.length) throw new Error(r.tagsAdd.userErrors.map((e: any) => e.message).join(', '))
      } else if (action === 'status') {
        const r = await shopifyAdminGraphql(`#graphql
          mutation Portal2Status($input: ProductUpdateInput!) { productUpdate(product: $input) { userErrors { message } } }
        `, { input: { id: gid, status: value } })
        if (r.productUpdate?.userErrors?.length) throw new Error(r.productUpdate.userErrors.map((e: any) => e.message).join(', '))
      } else if (action === 'storeOnly') {
        await portal2SetStoreOnly(gid, value === 'on')
      } else if (action === 'pricePct') {
        const v = await shopifyAdminGraphql(`#graphql
          query Portal2Variants($id: ID!) { product(id: $id) { variants(first: 100) { nodes { id price } } } }
        `, { id: gid })
        const variants = (v.product?.variants?.nodes ?? []).map((n: any) => ({ id: n.id, price: Math.round(Number(n.price) * (1 + pct / 100)).toFixed(2) }))
        const r = await shopifyAdminGraphql(`#graphql
          mutation Portal2Prices($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
            productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { message } }
          }
        `, { productId: gid, variants })
        if (r.productVariantsBulkUpdate?.userErrors?.length) throw new Error(r.productVariantsBulkUpdate.userErrors.map((e: any) => e.message).join(', '))
      } else {
        const check = await shopifyAdminGraphql(`#graphql
          query Portal2PubCheck($id: ID!) { product(id: $id) { descriptionHtml media(first: 1) { nodes { id } } } }
        `, { id: gid })
        if (!check.product?.media?.nodes?.length) throw new Error('Saknar bild')
        if (!String(check.product.descriptionHtml ?? '').replace(/<[^>]*>/g, '').trim()) throw new Error('Saknar beskrivning')
        await portal2PublishProduct(gid)
      }
      results.push({ id: plan.id, title: plan.title, ok: true })
    } catch (err: any) {
      results.push({ id: plan.id, title: plan.title, ok: false, message: err?.statusMessage || err?.message || 'Misslyckades' })
    }
  }

  portal2InvalidateCatalog()
  return { applied: true, results }
})
