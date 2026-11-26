// Portal 2.0 — one interface for every transport provider, so Shipmondo (PostNord), DHL Freight and any later one can be
// swapped or added without touching the order flow.
export type ShipmentOrder = {
  orderId: string
  orderName: string
  recipient: { name: string, address1: string, address2?: string | null, zip: string, city: string, countryCode: string, phone?: string | null, email?: string | null }
  weightKg: number
  /** Provider service code chosen from the order's shipping method (see carriers/index.ts). */
  service: string
  servicePointId?: string | null
}

export type ShipmentResult = {
  shipmentId: string
  trackingNumber: string
  trackingUrl: string
  /** 10×15 cm / 203 dpi when the provider supports ZPL */
  labelZpl?: string
  /** Base64 PDF fallback */
  labelPdf?: string
}

export type ServicePoint = { id: string, name: string, address: string, zip: string, city: string }

export interface CarrierAdapter {
  id: 'shipmondo' | 'dhl'
  label: string
  /** Names of environment variables that are missing (empty = ready to use). */
  missingEnv(): string[]
  createShipment(order: ShipmentOrder): Promise<ShipmentResult>
  getServicePoints(postalCode: string): Promise<ServicePoint[]>
  createReturn(order: ShipmentOrder): Promise<ShipmentResult>
}
