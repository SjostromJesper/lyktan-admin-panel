// Shipmondo public API v3 (https://app.shipmondo.com/api/public/v3/openapi.json) — books PostNord (and other)
// shipments through Shipmondo's agreement or the shop's own. Replaces the direct PostNord integration.
//
// Environment (required): SHIPMONDO_API_USER, SHIPMONDO_API_KEY   (Shipmondo → Settings → Integrations → API)
// Product codes (the ones you need): SHIPMONDO_PRODUCT_OMBUD, SHIPMONDO_PRODUCT_HEM, SHIPMONDO_PRODUCT_VARUBREV
//   — copy the exact product_code from GET /api/portal2/carriers/shipmondo-products (or Shipmondo's webportal).
// Optional: SHIPMONDO_BASE_URL (default: the SANDBOX — set https://app.shipmondo.com/api/public/v3 for production),
//   SHIPMONDO_OWN_AGREEMENT=true (book on the shop's own carrier agreement, default false = Shipmondo's agreement),
//   SHIPMONDO_LABEL_FORMAT (default 10x19_zpl), SHIPMONDO_LABEL_DPI (default 200),
//   SHIPMONDO_SENDER_NAME / _ADDRESS1 / _ZIPCODE / _CITY / _EMAIL / _PHONE (default: the account's sender).
import type { CarrierAdapter, ShipmentOrder, ShipmentResult, ServicePoint } from './types'

const REQUIRED = ['SHIPMONDO_API_USER', 'SHIPMONDO_API_KEY']
const SANDBOX_BASE_URL = 'https://sandbox.shipmondo.com/api/public/v3'

export const portal2ShipmondoEnvironment = () => (process.env.SHIPMONDO_BASE_URL ? 'production/custom' : 'test')

const baseUrl = () => (process.env.SHIPMONDO_BASE_URL || SANDBOX_BASE_URL).replace(/\/$/, '')
const authHeader = () => `Basic ${Buffer.from(`${process.env.SHIPMONDO_API_USER}:${process.env.SHIPMONDO_API_KEY}`).toString('base64')}`

export type ShipmondoService = 'ombud' | 'hem' | 'varubrev'

export const shipmondoServiceFor = (shippingTitle: string): ShipmondoService =>
  /ombud|collect/i.test(shippingTitle) ? 'ombud' : /hem|home/i.test(shippingTitle) ? 'hem' : /varubrev/i.test(shippingTitle) ? 'varubrev' : 'ombud'

const PRODUCT_ENV: Record<ShipmondoService, string> = { ombud: 'SHIPMONDO_PRODUCT_OMBUD', hem: 'SHIPMONDO_PRODUCT_HEM', varubrev: 'SHIPMONDO_PRODUCT_VARUBREV' }

/** Authenticated call to Shipmondo; Shipmondo answers errors as { error }. */
export const portal2ShipmondoFetch = async (path: string, init: { method?: string, body?: unknown } = {}) => {
  const response = await fetch(`${baseUrl()}${path}`, {
    method: init.method ?? 'GET',
    headers: { Authorization: authHeader(), Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20_000)
  })
  const body: any = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw createError({ statusCode: response.status === 401 ? 409 : 502, statusMessage: `Shipmondo avvisade anropet (${response.status}): ${JSON.stringify(body?.error ?? body).slice(0, 300)}` })
  }
  return body
}

const senderFromEnv = () => {
  const e = process.env
  if (!e.SHIPMONDO_SENDER_NAME || !e.SHIPMONDO_SENDER_ADDRESS1 || !e.SHIPMONDO_SENDER_ZIPCODE || !e.SHIPMONDO_SENDER_CITY) return undefined
  return { name: e.SHIPMONDO_SENDER_NAME, address1: e.SHIPMONDO_SENDER_ADDRESS1, zipcode: e.SHIPMONDO_SENDER_ZIPCODE, city: e.SHIPMONDO_SENDER_CITY, country_code: 'SE', email: e.SHIPMONDO_SENDER_EMAIL || undefined, mobile: e.SHIPMONDO_SENDER_PHONE || undefined }
}

const trackingUrlFor = (carrierCode: string, trackingNumber: string) =>
  /postnord/i.test(carrierCode) ? `https://www.postnord.se/en/tracking?shipmentId=${encodeURIComponent(trackingNumber)}` : ''

export const shipmondo: CarrierAdapter = {
  id: 'shipmondo',
  label: 'PostNord',

  missingEnv: () => REQUIRED.filter((name) => !process.env[name]),

  async createShipment(order: ShipmentOrder): Promise<ShipmentResult> {
    const missing = this.missingEnv()
    if (missing.length) throw createError({ statusCode: 409, statusMessage: `Shipmondo är inte konfigurerat. Saknas: ${missing.join(', ')}` })

    const service = order.service as ShipmondoService
    const productEnv = PRODUCT_ENV[service]
    if (!productEnv) throw createError({ statusCode: 400, statusMessage: `Okänd frakttjänst: ${order.service}` })
    const productCode = process.env[productEnv]
    if (!productCode) throw createError({ statusCode: 409, statusMessage: `Shipmondo-produkt saknas för "${service}". Sätt ${productEnv} (produktkoden hittar du i Shipmondo).` })

    const r = order.recipient
    const labelFormat = process.env.SHIPMONDO_LABEL_FORMAT || '10x19_zpl'
    const sender = senderFromEnv()

    const body: Record<string, unknown> = {
      own_agreement: process.env.SHIPMONDO_OWN_AGREEMENT === 'true',
      product_code: productCode,
      service_codes: '',
      reference: order.orderName,
      label_format: labelFormat,
      ...(labelFormat.endsWith('zpl') ? { label_dpi: Number(process.env.SHIPMONDO_LABEL_DPI) === 300 ? 300 : 200 } : {}),
      ...(sender ? { sender } : {}),
      receiver: {
        name: r.name,
        address1: r.address1,
        address2: r.address2 || undefined,
        zipcode: r.zip,
        city: r.city,
        country_code: r.countryCode,
        email: r.email || undefined,
        mobile: r.phone || undefined
      },
      parcels: [{ quantity: 1, weight: Math.max(100, Math.round(order.weightKg * 1000)) }]
    }
    if (service === 'ombud') {
      if (order.servicePointId) body.service_point = { id: order.servicePointId, country_code: r.countryCode }
      else body.automatic_select_service_point = true
    }

    const shipment = await portal2ShipmondoFetch('/shipments', { method: 'POST', body })
    const trackingNumber = String(shipment?.pkg_no ?? shipment?.parcels?.[0]?.pkg_no ?? '')
    if (!shipment?.id || !trackingNumber) throw createError({ statusCode: 502, statusMessage: 'Shipmondo svarade utan sändnings-id eller spårningsnummer.' })

    // Labels come with the response when label_format is set; otherwise (or if empty) fetch them separately.
    let labels: { base64?: string, file_format?: string }[] = Array.isArray(shipment.labels) ? shipment.labels : []
    if (!labels.length) {
      labels = await portal2ShipmondoFetch(`/shipments/${shipment.id}/labels?label_format=${encodeURIComponent(labelFormat)}`).catch(() => [])
    }
    const label = labels.find((l) => l?.base64)
    const isZpl = labelFormat.endsWith('zpl')

    return {
      shipmentId: String(shipment.id),
      trackingNumber,
      trackingUrl: trackingUrlFor(String(shipment.carrier_code ?? ''), trackingNumber),
      labelZpl: label?.base64 && isZpl ? Buffer.from(label.base64, 'base64').toString('utf8') : undefined,
      labelPdf: label?.base64 && !isZpl ? label.base64 : undefined
    }
  },

  async getServicePoints(_postalCode: string): Promise<ServicePoint[]> {
    // TODO: GET /service_point/service_points (product_code, country_code, zipcode). Not part of this release.
    return []
  },

  async createReturn(_order: ShipmentOrder): Promise<ShipmentResult> {
    throw createError({ statusCode: 501, statusMessage: 'Returetiketter är inte byggda än.' })
  }
}
