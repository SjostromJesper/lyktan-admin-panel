// Portal 2.0 — product list with quick filters, facets, sorting and paging.
// Filters come from the query string so a filtered view can be bookmarked:
//   kategori=event|<produkttyp>|ovrigt  status=alla|aktiva|utkast|slut|lag|ejweb|butik  q=  tag=a,b  vendor=a,b  min=  max=  sort=  page=
const PAGE_SIZE = 50

const STATUS_FILTERS: Record<string, (p: CatalogProduct) => boolean> = {
  alla: () => true,
  aktiva: (p) => p.status === 'ACTIVE',
  utkast: (p) => p.status === 'DRAFT',
  slut: (p) => p.status === 'ACTIVE' && p.stock <= 0,
  lag: (p) => p.status === 'ACTIVE' && p.stock >= 1 && p.stock <= 2,
  ejweb: (p) => p.status === 'ACTIVE' && !p.web,
  butik: (p) => p.storeOnly
}

const SORTS: Record<string, (a: CatalogProduct, b: CatalogProduct) => number> = {
  updated: (a, b) => b.updated.localeCompare(a.updated),
  created: (a, b) => b.created.localeCompare(a.created),
  name: (a, b) => a.title.localeCompare(b.title, 'sv'),
  priceAsc: (a, b) => a.price - b.price,
  priceDesc: (a, b) => b.price - a.price,
  stockAsc: (a, b) => a.stock - b.stock,
  stockDesc: (a, b) => b.stock - a.stock
}

const list = (value: unknown) => String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean)

export default defineEventHandler(async (event) => {
  await requireAccess(event, 'products', 'view')

  const query = getQuery(event)
  const catalog = await portal2LoadCatalog()

  const status = String(query.status ?? 'alla')
  const q = String(query.q ?? '').trim().toLowerCase()
  const tags = list(query.tag)
  const vendors = list(query.vendor)
  const min = query.min === undefined || query.min === '' ? null : Number(query.min)
  const max = query.max === undefined || query.max === '' ? null : Number(query.max)
  const kategori = String(query.kategori ?? '').trim().toLowerCase()
  const sort = SORTS[String(query.sort)] ? String(query.sort) : 'updated'
  const page = Math.max(1, Number(query.page) || 1)

  // Everything except the status chip, so the chip counts reflect the other filters.
  const base = catalog.filter((p) => {
    if (q) {
      const haystack = [p.title, ...p.skus, ...p.barcodes].join(' ').toLowerCase()
      if (!haystack.includes(q)) return false
    }
    if (tags.length && !tags.some((t) => p.tags.includes(t))) return false
    if (vendors.length && !vendors.includes(p.vendor)) return false
    if (min !== null && Number.isFinite(min) && p.price < min) return false
    if (max !== null && Number.isFinite(max) && p.price > max) return false
    return true
  })

  // Flikarna (kategori) räknas på de övriga filtren men inte på statusknapparna; statusknapparna räknas inom vald flik.
  const inCategory = kategori && kategori !== 'alla' ? base.filter((p) => portal2CategoryOf(p).key === kategori) : base
  const counts = Object.fromEntries(Object.entries(STATUS_FILTERS).map(([key, fn]) => [key, inCategory.filter(fn).length]))
  const filtered = inCategory.filter(STATUS_FILTERS[status] ?? STATUS_FILTERS.alla!).sort(SORTS[sort]!)

  // Flikarna byggs av hela katalogen så att de ligger fast när man filtrerar: Event först, sedan typerna efter antal, Övrigt sist.
  const tabs = new Map<string, { key: string, label: string, total: number, count: number }>()
  for (const p of catalog) {
    const c = portal2CategoryOf(p)
    if (!tabs.has(c.key)) tabs.set(c.key, { ...c, total: 0, count: 0 })
    tabs.get(c.key)!.total++
  }
  for (const p of base) tabs.get(portal2CategoryOf(p).key)!.count++
  const rank = (k: string) => (k === 'event' ? 0 : k === 'ovrigt' ? 2 : 1)
  const categories = [...tabs.values()]
    .sort((a, b) => rank(a.key) - rank(b.key) || b.total - a.total || a.label.localeCompare(b.label, 'sv'))
    .map(({ key, label, count }) => ({ key, label, count }))

  const countBy = (pick: (p: CatalogProduct) => string[]) => {
    const map = new Map<string, number>()
    for (const p of catalog) for (const v of pick(p)) if (v && !/^(skick|språk|set|rarity):/i.test(v)) map.set(v, (map.get(v) ?? 0) + 1)
    return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'sv')).map(([name, count]) => ({ name, count }))
  }

  const start = (page - 1) * PAGE_SIZE

  return {
    total: catalog.length,
    categories,
    allCount: base.length,
    counts,
    matching: filtered.length,
    page,
    pageSize: PAGE_SIZE,
    products: filtered.slice(start, start + PAGE_SIZE).map((p) => ({
      id: p.id, title: p.title, vendor: p.vendor, sku: p.skus[0] ?? '', tags: p.tags, status: p.status,
      stock: p.stock, price: p.price, imageUrl: p.imageUrl, web: p.web, storeOnly: p.storeOnly
    })),
    facets: {
      tags: countBy((p) => p.tags).slice(0, 40),
      vendors: countBy((p) => [p.vendor]).slice(0, 12)
    }
  }
})
