// Portal 2.0 — "Skanna in batch". Reads and writes the existing scan
// pipeline (/api/scan/*, scan_batches / scan_items); the shelf fields come
// from /api/portal2/singles.
import { CARD_GAME_LABELS } from '#shared/utils/cardGames'
import type { Shelf } from './usePickRepo'

export type Channel = 'Cardmarket' | 'Shopify' | 'Båda'
export const CHANNELS: Channel[] = ['Cardmarket', 'Shopify', 'Båda']
const CHANNEL_TO_DB: Record<Channel, 'cardmarket' | 'shopify' | 'both'> = { Cardmarket: 'cardmarket', Shopify: 'shopify', Båda: 'both' }
const CHANNEL_FROM_DB: Record<string, Channel> = { cardmarket: 'Cardmarket', shopify: 'Shopify', both: 'Båda' }

export type BatchSummary = {
  id: string
  name: string
  status: string
  created_at: string
  batch_no: number | null
  shelf_color: Shelf | null
  shelf_plan: number | null
  item_count: number
}

export type SingleRow = {
  id: string
  name: string
  game: string
  set: string
  condition: string
  imageUrl: string | null
  // Matched to a reference card (or typed in) and not waiting for a human decision.
  sure: boolean
  confirmed: boolean
  // Has a card identity, so it can be confirmed/published.
  hasCard: boolean
  channel: Channel
  priceSek: number | null
  trendEur: number | null
  published: boolean
  publishError: string | null
  label: string
}

export type SinglesBatch = BatchSummary & { rows: SingleRow[] }

/** Label code on the shelf label: {hyllplan}-{batch}-{löpnummer}, e.g. 3-044-017. */
export const singleLabel = (shelfPlan: number | null, batchNo: number | null, serial: number) =>
  `${shelfPlan ?? '?'}-${batchNo == null ? '???' : String(batchNo).padStart(3, '0')}-${String(serial).padStart(3, '0')}`

const toRow = (item: any, batch: BatchSummary): SingleRow => {
  const card = item.matched_card
  const name = card?.name ?? item.manual_name ?? ''
  const hasCard = Boolean(card || (item.is_manual && item.manual_name))

  return {
    id: item.id,
    name: name || 'Okänt kort',
    game: CARD_GAME_LABELS[card?.game ?? item.game ?? ''] ?? '',
    set: [card?.set_name ?? item.manual_set_name, card?.collector_number ?? item.manual_collector_number ? `#${card?.collector_number ?? item.manual_collector_number}` : ''].filter(Boolean).join(' '),
    condition: item.condition,
    imageUrl: item.image_source === 'reference' ? (card?.image_url ?? item.image_url) : (item.image_url ?? card?.image_url ?? null),
    sure: item.status === 'matched' || item.status === 'confirmed',
    confirmed: item.status === 'confirmed',
    hasCard,
    channel: CHANNEL_FROM_DB[item.sales_channel] ?? 'Båda',
    priceSek: item.price_sek ?? null,
    trendEur: item.price_trend_eur ?? null,
    published: item.publish_status === 'published',
    publishError: item.publish_status === 'failed' ? (item.publish_error ?? 'Publiceringen misslyckades') : null,
    label: singleLabel(batch.shelf_plan, batch.batch_no, item.position)
  }
}

export const useSinglesRepo = () => {
  const listBatches = async () => (await $fetch<{ batches: BatchSummary[] }>('/api/portal2/singles/batches')).batches

  const loadBatch = async (summary: BatchSummary): Promise<SinglesBatch> => {
    const res = await $fetch<{ items: any[] }>(`/api/scan/batches/${summary.id}`)
    return { ...summary, rows: res.items.filter((i) => i.status !== 'skipped').map((i) => toRow(i, summary)) }
  }

  const setShelf = (batchId: string, patch: { shelf_color?: Shelf | null, shelf_plan?: number | null }) =>
    $fetch(`/api/portal2/singles/batches/${batchId}`, { method: 'PATCH', body: patch })

  const setChannel = (id: string, channel: Channel) =>
    $fetch(`/api/scan/items/${id}`, { method: 'PATCH', body: { sales_channel: CHANNEL_TO_DB[channel] } })

  const setChannelAll = (batchId: string, ids: string[], channel: Channel) =>
    $fetch(`/api/scan/batches/${batchId}/bulk`, { method: 'POST', body: { ids, patch: { sales_channel: CHANNEL_TO_DB[channel] } } })

  const confirm = (batchId: string, ids: string[]) =>
    $fetch<{ updated: number, skippedUnmatched: number }>(`/api/scan/batches/${batchId}/bulk`, { method: 'POST', body: { ids, patch: { status: 'confirmed' } } })

  // One card per call (keeps each request inside the serverless time limit).
  const publishOne = (batchId: string, id: string) =>
    $fetch(`/api/scan/batches/${batchId}/publish`, { method: 'POST', body: { id } })

  return { listBatches, loadBatch, setShelf, setChannel, setChannelAll, confirm, publishOne }
}
