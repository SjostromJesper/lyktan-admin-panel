// Portal 2.0 — "Kortinköp". Works on the existing buy offers
// (/api/kortinkop, buy_offers + buy_offer_lines) and shares their pricing rules.
export type BuyCard = {
  key: string
  id?: string
  name: string
  cardSet: string
  cardNumber: string
  condition: string
  qty: number
  marketValueKr: number
  buying: boolean
  // Client-only: NM price and picture from the card search, used to re-price on condition change.
  baseKr?: number | null
  imageUrl?: string | null
}

export type CardHit = {
  id: string
  game: string
  name: string
  setName: string
  setCode: string
  number: string
  imageUrl: string | null
  trendEur: number | null
  baseKr: number | null
}

export type OfferListItem = { id: string, number: string, status: string, customer_name: string, grand_total_kr: number | null, created_at: string }

export type OfferSettings = { defaultPct: number, creditBonusPct: number, feeKr: number }

export type Valuation = {
  id: string
  number: string
  status: string
  customer: string
  feeKr: number
  cards: BuyCard[]
}

const fromLine = (l: any): BuyCard => ({
  key: l.id, id: l.id, name: l.name, cardSet: l.card_set ?? '', cardNumber: l.card_number ?? '', condition: l.condition,
  qty: l.qty, marketValueKr: Number(l.market_value_kr), buying: l.sell
})

export const useBuylistRepo = () => {
  const settings = async (): Promise<OfferSettings> => {
    const { settings: s } = await $fetch<{ settings: any }>('/api/kortinkop/settings')
    return { defaultPct: Number(s.default_pct), creditBonusPct: Number(s.credit_bonus_pct), feeKr: Number(s.fee_kr) }
  }

  const start = async (): Promise<Valuation> => {
    const { offer } = await $fetch<{ offer: any }>('/api/kortinkop', { method: 'POST' })
    return { id: offer.id, number: offer.number, status: offer.status, customer: '', feeKr: Number(offer.fee_kr), cards: [] }
  }

  // The existing offer route replaces the whole line set, so every save sends everything.
  const save = async (v: Valuation, pct: number, payout: 'cash' | 'credit', creditBonusPct: number) => {
    const res = await $fetch<{ offer: any, lines: any[] }>(`/api/kortinkop/${v.id}`, {
      method: 'PATCH',
      body: {
        customerName: v.customer,
        feeKr: v.feeKr,
        feePaidAtSubmission: true,
        paymentMethod: payout === 'credit' ? 'store_credit' : 'swish',
        creditBonusPct,
        lines: v.cards.map((c) => ({ id: c.id, sell: c.buying, name: c.name, cardSet: c.cardSet, cardNumber: c.cardNumber, condition: c.condition, qty: c.qty, marketValueKr: c.marketValueKr, pct }))
      }
    })
    v.cards = res.lines.map(fromLine)
    return res.offer as { offer_total_kr: number, credit_bonus_kr: number, fee_effect_kr: number, grand_total_kr: number }
  }

  const accept = (v: Valuation) =>
    $fetch<{ batch: { id: string, batch_no: number | null } }>(`/api/portal2/kortinkop/${v.id}/accept`, { method: 'POST' })

  const searchCards = (q: string) =>
    $fetch<{ cards: CardHit[], factors: Record<string, number> }>('/api/portal2/kortinkop/cards', { query: { q } })

  const listOpen = async () =>
    (await $fetch<{ offers: OfferListItem[] }>('/api/kortinkop')).offers.filter((o) => o.status === 'draft' || o.status === 'offered' || o.status === 'accepted').slice(0, 8)

  const open = async (id: string): Promise<Valuation & { pct: number, payout: 'cash' | 'credit' }> => {
    const { offer, lines } = await $fetch<{ offer: any, lines: any[] }>(`/api/kortinkop/${id}`)
    return {
      id: offer.id, number: offer.number, status: offer.status, customer: offer.customer_name ?? '', feeKr: Number(offer.fee_kr),
      cards: lines.map(fromLine), pct: lines.length ? Number(lines[0].pct) : 60, payout: offer.payment_method === 'store_credit' ? 'credit' : 'cash'
    }
  }

  return { settings, start, save, accept, searchCards, listOpen, open }
}
