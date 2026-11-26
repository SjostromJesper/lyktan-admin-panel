// Portal 2.0 — "Skapa fraktsedel & skicka": book the shipment with the carrier, keep the shipment id on the
// order (so it can never be booked twice), then create the Shopify fulfillment with tracking and
// notifyCustomer. Returns the label so the page can print it.
import { portal2CarrierForShipping } from '../../../../utils/carriers'
import { shipmondoServiceFor } from '../../../../utils/carriers/shipmondo'

export default defineEventHandler(async (event) => {
  await requireAccess(event, 'webshop_orders', 'edit')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^\d+$/.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt order-id' })
  const gid = `gid://shopify/Order/${id}`

  const data = await shopifyAdminGraphql(`#graphql
    query Portal2LabelOrder($id: ID!) {
      order(id: $id) {
        name email phone totalWeight
        shippingAddress { name address1 address2 zip city countryCodeV2 phone }
        shippingLines(first: 1) { nodes { title } }
        shipment: metafield(namespace: "portal2", key: "shipment") { value }
        fulfillmentOrders(first: 10) { nodes { id status deliveryMethod { methodType } } }
      }
    }
  `, { id: gid })

  const order = data.order
  if (!order) throw createError({ statusCode: 404, statusMessage: 'Ordern hittades inte' })

  if (order.shipment?.value) {
    throw createError({ statusCode: 409, statusMessage: `Ordern har redan en bokad sändning (${order.shipment.value.slice(0, 120)}). Den bokas inte om.` })
  }

  const open = (order.fulfillmentOrders?.nodes ?? []).filter((fo: any) => ['OPEN', 'IN_PROGRESS', 'SCHEDULED'].includes(fo.status) && fo.deliveryMethod?.methodType !== 'PICK_UP')
  if (!open.length) throw createError({ statusCode: 409, statusMessage: 'Ordern har inget som kan skickas (redan skickad eller upphämtning).' })

  const shippingTitle: string | null = order.shippingLines?.nodes?.[0]?.title ?? null
  const carrier = portal2CarrierForShipping(shippingTitle)
  if (!carrier) throw createError({ statusCode: 400, statusMessage: `Kan inte avgöra transportör från fraktsättet "${shippingTitle ?? 'saknas'}".` })

  const missing = carrier.missingEnv()
  if (missing.length) throw createError({ statusCode: 409, statusMessage: `${carrier.label} är inte konfigurerat. Saknas: ${missing.join(', ')}` })

  const a = order.shippingAddress
  if (!a?.address1 || !a.zip || !a.city) throw createError({ statusCode: 400, statusMessage: 'Ordern saknar komplett leveransadress.' })

  const shipment = await carrier.createShipment({
    orderId: id,
    orderName: order.name,
    recipient: { name: a.name ?? 'Kund', address1: a.address1, address2: a.address2, zip: a.zip, city: a.city, countryCode: a.countryCodeV2 ?? 'SE', phone: a.phone ?? order.phone, email: order.email },
    weightKg: Math.max(0.1, Number(order.totalWeight ?? 0) / 1000) || 1,
    service: carrier.id === 'shipmondo' ? shipmondoServiceFor(shippingTitle ?? '') : 'standard'
  })

  // Record the booking FIRST, so a failure further down can never lead to a second booking.
  const saveMeta = await shopifyAdminGraphql(`#graphql
    mutation Portal2SaveShipment($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { message } } }
  `, { m: [{ ownerId: gid, namespace: 'portal2', key: 'shipment', type: 'single_line_text_field', value: `${carrier.id}:${shipment.shipmentId}:${shipment.trackingNumber}` }] })

  const warnings: string[] = []
  if (saveMeta.metafieldsSet?.userErrors?.length) warnings.push('Sändnings-id kunde inte sparas på ordern – boka inte om den manuellt.')

  const fulfillment = await shopifyAdminGraphql(`#graphql
    mutation Portal2LabelFulfill($fulfillment: FulfillmentInput!) {
      fulfillmentCreate(fulfillment: $fulfillment) { userErrors { message } }
    }
  `, {
    fulfillment: {
      lineItemsByFulfillmentOrder: open.map((fo: any) => ({ fulfillmentOrderId: fo.id })),
      notifyCustomer: true,
      trackingInfo: { number: shipment.trackingNumber, company: carrier.label, url: shipment.trackingUrl }
    }
  })
  if (fulfillment.fulfillmentCreate?.userErrors?.length) {
    warnings.push(`Sändningen är bokad (${shipment.trackingNumber}) men ordern kunde inte markeras som skickad: ${fulfillment.fulfillmentCreate.userErrors.map((e: any) => e.message).join(', ')}`)
  }

  return { carrier: carrier.id, trackingNumber: shipment.trackingNumber, trackingUrl: shipment.trackingUrl, labelZpl: shipment.labelZpl ?? null, labelPdf: shipment.labelPdf ?? null, warnings }
})
