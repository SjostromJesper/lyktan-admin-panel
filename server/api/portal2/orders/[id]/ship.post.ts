// Portal 2.0 — mark a delivery order as shipped: creates the Shopify
// fulfillment with the tracking number and (by default) lets Shopify e-mail
// the customer. The PostNord label itself comes later; until then the
// tracking number is typed in from the label printed the usual way.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'webshop_orders', 'edit')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^\d+$/.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt order-id' })

  const body = (await readBody<{ trackingNumber?: string }>(event)) ?? {}
  const trackingNumber = String(body.trackingNumber ?? '').replace(/\s+/g, '').slice(0, 60)

  if (trackingNumber && !/^[A-Za-z0-9-]{6,40}$/.test(trackingNumber)) {
    throw createError({ statusCode: 400, statusMessage: 'Spårningsnumret ser fel ut (6–40 tecken, bara bokstäver/siffror)' })
  }

  const data = await shopifyAdminGraphql(`#graphql
    query Portal2ShipOrder($id: ID!) {
      order(id: $id) {
        fulfillmentOrders(first: 10) { nodes { id status deliveryMethod { methodType } } }
      }
    }
  `, { id: `gid://shopify/Order/${id}` })

  if (!data.order) throw createError({ statusCode: 404, statusMessage: 'Ordern hittades inte' })

  const open = (data.order.fulfillmentOrders?.nodes ?? []).filter(
    (fo: any) => ['OPEN', 'IN_PROGRESS', 'SCHEDULED'].includes(fo.status) && fo.deliveryMethod?.methodType !== 'PICK_UP'
  )

  if (!open.length) throw createError({ statusCode: 409, statusMessage: 'Ordern har inget som kan skickas (redan skickad eller upphämtning)' })

  const result = await shopifyAdminGraphql(`#graphql
    mutation Portal2Ship($fulfillment: FulfillmentInput!) {
      fulfillmentCreate(fulfillment: $fulfillment) {
        fulfillment { id status }
        userErrors { message }
      }
    }
  `, {
    fulfillment: {
      lineItemsByFulfillmentOrder: open.map((fo: any) => ({ fulfillmentOrderId: fo.id })),
      notifyCustomer: true,
      ...(trackingNumber
        ? { trackingInfo: { number: trackingNumber, company: 'PostNord', url: `https://www.postnord.se/en/tracking?shipmentId=${encodeURIComponent(trackingNumber)}` } }
        : {})
    }
  })

  const errors = result.fulfillmentCreate?.userErrors ?? []
  if (errors.length) throw createError({ statusCode: 502, statusMessage: errors.map((e: any) => e.message).join(', ') })

  return { shipped: true, tracking: trackingNumber || null }
})
