import { CARD_GAME_LABELS } from '#shared/utils/cardGames'

// Portal 2.0 — "Plocka": webshop orders with single cards that still need a
// physical copy picked. Builds on /api/scan/stock/orders (which knows which
// copies are for sale) and adds where each copy is stored (shelf + label code).
type Copy = {
  id: string
  batch_id: string
  position: number
  game: string | null
  name: string | null
  set_name: string | null
  condition: string
  image_path: string | null
  image_source: string | null
  reference_image_url: string | null
}

type Pending = { orderName: string, createdAt: string, financialStatus: string | null, sku: string, title: string, remaining: number, copies: Copy[] }

export default defineEventHandler(async (event) => {
  await requireAccess(event, 'scan', 'view')

  const stock = await $fetch<{ pending: Pending[] }>('/api/scan/stock/orders', {
    headers: { cookie: getHeader(event, 'cookie') ?? '' }
  })

  // Only paid orders are worth picking for.
  const pending = (stock.pending ?? []).filter((p) => !p.financialStatus || p.financialStatus === 'PAID' || p.financialStatus === 'PARTIALLY_PAID')

  if (!pending.length) return { orders: [] }

  const supabase = useSupabaseAdmin()
  const batchIds = [...new Set(pending.flatMap((p) => p.copies.map((c) => c.batch_id)))]
  const { data: batches } = batchIds.length
    ? await supabase.from('scan_batches').select('id, batch_no, shelf_color, shelf_plan').in('id', batchIds)
    : { data: [] as any[] }
  const batchById = new Map((batches ?? []).map((b: any) => [b.id, b]))

  const paths = pending.flatMap((p) => p.copies).filter((c) => c.image_source === 'scan' && c.image_path).map((c) => c.image_path!)
  const signed = new Map<string, string>()
  if (paths.length) {
    const { data } = await supabase.storage.from('scan-images').createSignedUrls(paths, 3600)
    for (const entry of data ?? []) if (entry.path && entry.signedUrl) signed.set(entry.path, entry.signedUrl)
  }

  // Cards added from the label page are stored by the sort tag printed on their label, not by shelf code.
  // (The query fails harmlessly until migration 0060 has been run.)
  const { data: tagged } = await supabase
    .from('scan_items')
    .select('id, sort_tag')
    .in('id', pending.flatMap((p) => p.copies.map((c) => c.id)))
    .not('sort_tag', 'is', null)
  const sortTags = new Map((tagged ?? []).map((t: any) => [t.id, t.sort_tag as string]))

  const byOrder = new Map<string, { orderName: string, createdAt: string, cards: any[], shortage: number }>()

  for (const line of pending) {
    const order = byOrder.get(line.orderName) ?? { orderName: line.orderName, createdAt: line.createdAt, cards: [], shortage: 0 }
    const take = line.copies.slice(0, line.remaining)
    order.shortage += line.remaining - take.length

    for (const copy of take) {
      const batch: any = batchById.get(copy.batch_id)
      const plan = batch?.shelf_plan ?? '?'
      const no = batch?.batch_no != null ? String(batch.batch_no).padStart(3, '0') : '???'

      order.cards.push({
        itemId: copy.id,
        name: copy.name ?? line.title,
        info: [CARD_GAME_LABELS[copy.game ?? ''] ?? copy.game, copy.set_name, copy.condition].filter(Boolean).join(' · '),
        shelf: batch?.shelf_color ?? null,
        tag: sortTags.get(copy.id) ?? `${plan}-${no}-${String(copy.position).padStart(3, '0')}`,
        imageUrl: (copy.image_source === 'scan' && copy.image_path ? signed.get(copy.image_path) : null) ?? copy.reference_image_url ?? null
      })
    }

    byOrder.set(line.orderName, order)
  }

  return { orders: [...byOrder.values()].filter((o) => o.cards.length || o.shortage) }
})
