// Portal 2.0 — produktlista att välja bland för "köp X av en produkt" (t.ex. "Monster").
// Utan sökord visas katalogen i bokstavsordning, med sökord filtreras den på namn, SKU och EAN.
// Produkter som bara säljs i butik är med (de är precis de som räknas via kassaköp).
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'view')

  const q = String(getQuery(event).q ?? '').trim().toLowerCase().slice(0, 80)
  const catalog = await portal2LoadCatalog()

  const matches = catalog.filter((p) => {
    if (p.status === 'ARCHIVED') return false
    if (!q) return true
    return [p.title, ...p.skus, ...p.barcodes].join(' ').toLowerCase().includes(q)
  })

  matches.sort((a, b) => a.title.localeCompare(b.title, 'sv'))

  return {
    total: matches.length,
    products: matches.slice(0, 60).map((p) => ({ id: p.id, title: p.title, status: p.status, storeOnly: p.storeOnly, priceKr: p.price }))
  }
})
