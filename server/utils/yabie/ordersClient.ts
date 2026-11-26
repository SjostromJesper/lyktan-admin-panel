// Read-only client for Yabie's order history (the REST API behind Backstage). Pure logic with injected
// dependencies, so it can be tested without Nuxt. GET only – this module never writes to Yabie.
export type YabieOrder = {
  yabieId: string
  orderNumber: string
  createdAt: string
  totalCents: number
  totalSek: number
  state: string
  type: string
  isParked: boolean
  customer: unknown
}

export type OrdersDeps = {
  baseUrl: string // e.g. https://api.yabie.com/api
  getToken: () => Promise<string>
  /** Called once on a 401: refresh the token and return the new one (or throw). */
  refreshToken: () => Promise<string>
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  maxPages?: number
}

const PAGE_LENGTH = 100
// Spec: at least 300 ms between calls. A small margin covers timer and network jitter.
const MIN_DELAY_MS = 330

export class YabieApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const normalizeOrder = (raw: any): YabieOrder => ({
  yabieId: String(raw?.id ?? ''),
  orderNumber: String(raw?.orderNumber ?? ''),
  createdAt: String(raw?.dateCreated ?? ''),
  totalCents: Math.round(Number(raw?.totalCentAmount ?? 0)),
  totalSek: Math.round(Number(raw?.totalCentAmount ?? 0)) / 100,
  state: String(raw?.state ?? ''),
  type: String(raw?.type ?? ''),
  isParked: Boolean(raw?.isParked),
  customer: raw?.customer ?? null
})

/** Fetches every page of order history between two UTC ISO instants (inclusive start, exclusive end). */
export const fetchOrders = async (fromIso: string, toIso: string, deps: OrdersDeps): Promise<YabieOrder[]> => {
  const doFetch = deps.fetchImpl ?? fetch
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
  const maxPages = deps.maxPages ?? 30

  let token = await deps.getToken()
  let refreshed = false
  let lastCall = 0

  const getPage = async (pageNr: number): Promise<any> => {
    const query = new URLSearchParams({ 'from-date': fromIso, 'to-date': toIso, 'page-nr': String(pageNr), 'page-length': String(PAGE_LENGTH) })
    const url = `${deps.baseUrl}/orders/3.5.0/order/v3/history?${query}`

    for (let attempt = 0; attempt < 2; attempt++) {
      // Wait before EVERY call, including the retry after a token refresh.
      const wait = lastCall + MIN_DELAY_MS - Date.now()
      if (wait > 0) await sleep(wait)
      lastCall = Date.now()
      const response = await doFetch(url, { method: 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } })

      if (response.status === 401 && !refreshed) {
        // Token expired or revoked: refresh once and retry.
        refreshed = true
        token = await deps.refreshToken()
        continue
      }
      if (!response.ok) {
        throw new YabieApiError(response.status, response.status === 401 ? 'Yabie nekade åtkomst (401) även efter förnyelse – logga in igen.' : `Yabie svarade ${response.status}.`)
      }
      return response.json()
    }
    throw new YabieApiError(401, 'Yabie nekade åtkomst (401).')
  }

  const orders: YabieOrder[] = []
  const seen = new Set<string>()
  const add = (list: any[]) => {
    for (const raw of list) {
      const order = normalizeOrder(raw)
      if (order.yabieId && !seen.has(order.yabieId)) {
        seen.add(order.yabieId)
        orders.push(order)
      }
    }
  }

  const first = (await getPage(1))?.response
  add(first?.pagedList ?? [])

  // If the API counts pages from 0, page 1 was really the second page – fetch page 0 as well.
  if (Number(first?.offset ?? 0) > 0) add(((await getPage(0))?.response?.pagedList) ?? [])

  const totalPages = Math.min(Number(first?.totalPages ?? 1), maxPages)
  for (let page = 2; page <= totalPages; page++) add(((await getPage(page))?.response?.pagedList) ?? [])

  return orders
}
