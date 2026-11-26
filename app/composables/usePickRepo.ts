// Portal 2.0 — "Plocka order". Reads webshop orders with single cards from
// /api/portal2/pick and marks each picked copy as sold through the existing
// stock route (the webshop already lowered Shopify's stock when it sold).
export type Shelf = 'Orange' | 'Blå' | 'Grön' | 'Lila' | 'Gul'

export const SHELF_COLORS: Record<Shelf, string> = {
  Orange: '#c43c00',
  Blå: '#1d4ed8',
  Grön: '#1f6b3a',
  Lila: '#6d28d9',
  Gul: '#8a6100'
}

export type PickCard = {
  itemId: string
  name: string
  info: string
  shelf: Shelf | null
  tag: string
  imageUrl: string | null
}

export type PickOrder = {
  orderName: string
  createdAt: string
  cards: PickCard[]
  // Copies the order needs that aren't in stock any more.
  shortage: number
}

export const usePickRepo = () => {
  // Number of orders waiting to be picked (badge in the menu).
  const pendingCount = useState('p2-pick-pending', () => 0)

  const loadOrders = async (): Promise<PickOrder[]> => {
    const res = await $fetch<{ orders: PickOrder[] }>('/api/portal2/pick')
    pendingCount.value = res.orders.length
    return res.orders
  }

  const markPicked = (card: PickCard, orderName: string) =>
    $fetch(`/api/scan/stock/${card.itemId}/status`, { method: 'POST', body: { action: 'sold', channel: 'webbshop', orderName } })

  const undoPicked = (card: PickCard) =>
    $fetch(`/api/scan/stock/${card.itemId}/status`, { method: 'POST', body: { action: 'unsell' } })

  return { pendingCount, loadOrders, markPicked, undoPicked }
}
