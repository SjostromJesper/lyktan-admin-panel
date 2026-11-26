// Portal 2.0 — One Piece events at nearby shops. The data comes from Bandai TCG+'s public event search,
// but is pasted in by a person (no automated requests are made to Bandai): the page offers one link per
// shop, the user opens them in a browser and pastes the JSON text, and this file turns it into events.
export const PORTAL2_BANDAI_SHOPS = [
  { id: 18679, name: 'Butik Lyktan', own: true },
  { id: 18544, name: 'Speltrollet', own: false },
  { id: 1294, name: 'Alphaspel', own: false },
  { id: 1541, name: "Dragon's Lair", own: false },
  { id: 17300, name: 'Miniature Metropolis', own: false }
] as const

export type BandaiEvent = {
  id: number
  shopId: number
  shop: string
  own: boolean
  date: string
  time: string
  title: string
  city: string
  maxPlayers: number | null
  feeSek: number | null
  canceled: boolean
  url: string
}

/** Every top-level JSON object/array in a pasted text (several responses can be pasted one after another). */
const jsonValues = (text: string) => {
  const out: unknown[] = []
  let depth = 0
  let start = -1
  let inString = false
  let escaped = false

  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (inString) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') inString = true
    else if (c === '{' || c === '[') {
      if (depth === 0) start = i
      depth++
    } else if (c === '}' || c === ']') {
      depth--
      if (depth === 0 && start >= 0) {
        try { out.push(JSON.parse(text.slice(start, i + 1))) } catch { /* not JSON – skip */ }
        start = -1
      }
      if (depth < 0) depth = 0
    }
  }
  return out
}

/** Pasted API text → our shops' events (de-duplicated, others ignored). */
export const portal2ParseBandaiPaste = (raw: string) => {
  const byId = new Map<number, BandaiEvent>()
  let seen = 0

  for (const value of jsonValues(raw)) {
    const list: any[] = Array.isArray(value) ? value : ((value as any)?.success?.event_list ?? (value as any)?.event_list ?? [])
    for (const e of list) {
      seen++
      const shop = PORTAL2_BANDAI_SHOPS.find((s) => s.id === Number(e?.organizer_id))
      if (!shop || !e.start_datetime) continue
      const [date, time] = String(e.start_datetime).split('T')
      byId.set(Number(e.id), {
        id: Number(e.id), shopId: shop.id, shop: shop.name, own: shop.own, date: date!, time: (time ?? '').slice(0, 5),
        title: String(e.event_series_title ?? 'Event'), city: String(e.city_code ?? ''),
        maxPlayers: e.max_join_count == null ? null : Number(e.max_join_count),
        feeSek: e.entryFee == null ? null : Math.round(Number(e.entryFee)),
        canceled: Boolean(e.is_canceled),
        url: `https://www.bandai-tcg-plus.com/event/${e.id}`
      })
    }
  }

  const events = [...byId.values()].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
  return { events, seen }
}

/** The page links to open (one per shop, next three months). */
export const portal2BandaiLinks = (today: string) => {
  const end = new Date(new Date(`${today}T12:00:00Z`).setUTCMonth(new Date(`${today}T12:00:00Z`).getUTCMonth() + 3)).toISOString().slice(0, 10)
  return PORTAL2_BANDAI_SHOPS.map((s) => ({
    id: s.id,
    name: s.name,
    // Same parameters as Bandai's own search page. application_open_flg=0 is what makes events show up
    // before their registration has opened – without it only events open for applications are returned.
    url: `https://api.bandai-tcg-plus.com/api/user/event/list?application_open_flg=0&country_code%5B%5D=SE&current_lat&current_lng&end_date=${end}&favorite=0&game_title_id=4&limit=50&no_use_tcg_plus&offset=0&order=1&organizer_id=${s.id}&past_event_display_flg=0&pref_code%5B%5D=&start_date=${today}`
  }))
}
