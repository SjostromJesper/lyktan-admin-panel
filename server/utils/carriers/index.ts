import type { CarrierAdapter } from './types'
import { shipmondo } from './shipmondo'
import { dhl } from './dhl'

export const portal2Carriers: Record<string, CarrierAdapter> = { shipmondo, dhl }

/** Picks the carrier from the order's shipping method title (e.g. "PostNord Ombud"). */
export const portal2CarrierForShipping = (title: string | null): CarrierAdapter | null => {
  const t = title ?? ''
  if (/dhl/i.test(t)) return dhl
  if (/postnord|ombud|varubrev|mypack|paket/i.test(t)) return shipmondo
  return null
}
