// MEMBERSHIP TEST — fetch one day's orders from Yabie (read-only) and compute XP in memory.
// Nothing is stored except "last successful fetch" on the connection row.
import { yabieRequireSuperAdmin } from '../../../utils/yabie/guard'
import { yabieConfig, yabieGetAccessToken, yabieRefresh, YabieAuthError } from '../../../utils/yabie/auth'
import { yabieUpdateConnection } from '../../../utils/yabie/store'
import { fetchOrders, YabieApiError } from '../../../utils/yabie/ordersClient'
import { memberLabel, shapeOf, xpFor } from '../../../utils/yabie/xp'

// The customer object's structure is undocumented: log its shape once (types only, no values).
let customerShapeLogged = false

export default defineEventHandler(async (event) => {
  await yabieRequireSuperAdmin(event)

  const requested = String(getQuery(event).date ?? '')
  const date = /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : getStockholmTodayIso()
  const next = new Date(new Date(`${date}T12:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10)
  // Swedish midnight → UTC instants, e.g. 2026-11-01T23:00:00.000Z.
  const from = portal2StockholmToIso(date, '00:00')
  const to = portal2StockholmToIso(next, '00:00')

  try {
    const cfg = await yabieConfig()
    // Make sure we have a valid token (refresh / login as needed) before the first page.
    await yabieGetAccessToken({ allowLogin: true })

    const orders = await fetchOrders(from, to, {
      baseUrl: cfg.apiBase,
      getToken: () => yabieGetAccessToken({ allowLogin: false }),
      refreshToken: () => yabieRefresh()
    })

    const rows = orders.map((o) => {
      const decision = xpFor(o)
      return {
        yabieId: o.yabieId, orderNumber: o.orderNumber, createdAt: o.createdAt, totalSek: o.totalSek, state: o.state, type: o.type, isParked: o.isParked,
        member: memberLabel(o.customer), xp: decision.xp, gives: decision.gives, xpReason: decision.reason
      }
    }).sort((a, b) => a.createdAt.localeCompare(b.createdAt))

    const firstCustomer = orders.map((o) => o.customer).find((c) => c && typeof c === 'object' && Object.keys(c as object).length)
    const customerShape = firstCustomer ? shapeOf(firstCustomer) : null
    if (customerShape && !customerShapeLogged) {
      customerShapeLogged = true
      console.info('[yabie] customer object shape (types only):', JSON.stringify(customerShape))
    }

    const states = new Map<string, { count: number, gives: boolean, sek: number }>()
    for (const r of rows) {
      const s = states.get(r.state) ?? { count: 0, gives: r.gives, sek: 0 }
      s.count++
      s.sek += r.totalSek
      s.gives = s.gives || r.gives
      states.set(r.state, s)
    }

    await yabieUpdateConnection({ last_fetch_at: new Date().toISOString(), last_error: null })

    return {
      date,
      from,
      to,
      orders: rows,
      summary: {
        count: rows.length,
        revenueSek: Math.round(rows.filter((r) => r.gives).reduce((s, r) => s + r.totalSek, 0) * 100) / 100,
        totalSekAll: Math.round(rows.reduce((s, r) => s + r.totalSek, 0) * 100) / 100,
        xp: rows.reduce((s, r) => s + r.xp, 0),
        withMember: rows.filter((r) => r.member).length,
        withoutMember: rows.filter((r) => !r.member).length
      },
      states: [...states.entries()].map(([state, v]) => ({ state: state || '(tomt)', count: v.count, gives: v.gives, totalSek: Math.round(v.sek * 100) / 100 })).sort((a, b) => b.count - a.count),
      types: [...new Set(rows.map((r) => r.type))],
      customerShape
    }
  } catch (err: any) {
    const message = err instanceof YabieAuthError || err instanceof YabieApiError ? err.message : (err?.statusMessage || 'Kunde inte hämta ordrar från Yabie.')
    // Store the message only (never tokens or customer data) so the status box can show it.
    await yabieUpdateConnection({ last_error: message }).catch(() => {})
    const status = err instanceof YabieAuthError ? (err.code === 'migration' ? 409 : 401) : err instanceof YabieApiError ? 502 : (err?.statusCode ?? 500)
    throw createError({ statusCode: status, statusMessage: message })
  }
})
