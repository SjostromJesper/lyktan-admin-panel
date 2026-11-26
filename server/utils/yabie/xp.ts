// MEMBERSHIP TEST – XP rules. 1 kr = 1 XP, rounded down: XP = floor(totalCentAmount / 100).
// Only completed purchases give XP. Which Yabie `state` values mean "completed" is not documented, so unknown
// states give NO XP and are shown in the UI for a decision.
import type { YabieOrder } from './ordersClient'

const NEGATIVE_STATE = /refund|return|cancel|void|annul|credit|revers|retur|makuler|annuller|kredit/i
const COMPLETED_STATE = /^(paid|complete|completed|closed|done|finished|settled|success|successful|ok|betald|genomförd|slutförd)$/i

export type XpDecision = { gives: boolean, xp: number, reason: string }

export const xpFor = (order: Pick<YabieOrder, 'state' | 'totalCents' | 'isParked'>): XpDecision => {
  if (order.isParked) return { gives: false, xp: 0, reason: 'Parkerad order' }
  if (NEGATIVE_STATE.test(order.state)) return { gives: false, xp: 0, reason: 'Retur/annullering' }
  if (order.totalCents <= 0) return { gives: false, xp: 0, reason: 'Belopp 0 eller negativt' }
  if (COMPLETED_STATE.test(order.state)) return { gives: true, xp: Math.floor(order.totalCents / 100), reason: 'Genomfört köp' }
  return { gives: false, xp: 0, reason: 'Okänt state – ger ingen XP' }
}

/** Best-effort member label from the (undocumented) customer object. */
export const memberLabel = (customer: unknown): string | null => {
  if (!customer || typeof customer !== 'object') return null
  const c = customer as Record<string, any>
  if (!Object.keys(c).length) return null
  const full = [c.firstName ?? c.firstname, c.lastName ?? c.lastname].filter(Boolean).join(' ').trim()
  const name = String(c.name ?? c.fullName ?? c.displayName ?? full ?? '').trim()
  if (name) return name
  const id = c.id ?? c.customerId ?? c.memberId ?? c.number
  return id != null && id !== '' ? `Kund ${id}` : 'Medlem (okänd form)'
}

/** Structure of an object with all values replaced by their type – safe to log (no personal data). */
export const shapeOf = (value: unknown, depth = 0): unknown => {
  if (value === null || value === undefined) return String(value)
  if (Array.isArray(value)) return value.length ? [shapeOf(value[0], depth + 1)] : []
  if (typeof value === 'object') {
    if (depth > 3) return '{…}'
    return Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, shapeOf(v, depth + 1)]))
  }
  return typeof value === 'string' ? `<string:${value.length}>` : `<${typeof value}>`
}
