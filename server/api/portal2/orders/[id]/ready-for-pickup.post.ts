// Portal 2.0 — mark an in-store-pickup order as ready for pickup. Shopify
// then sends the customer its "ready for pickup" notification.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'webshop_orders', 'edit')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^\d+$/.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt order-id' })

  const data = await shopifyAdminGraphql(`#graphql
    query Portal2PickupOrders($id: ID!) {
      order(id: $id) {
        fulfillmentOrders(first: 10) { nodes { id status deliveryMethod { methodType } } }
      }
    }
  `, { id: `gid://shopify/Order/${id}` })

  if (!data.order) throw createError({ statusCode: 404, statusMessage: 'Ordern hittades inte' })

  const pickup = (data.order.fulfillmentOrders?.nodes ?? []).filter(
    (fo: any) => fo.deliveryMethod?.methodType === 'PICK_UP' && (fo.status === 'OPEN' || fo.status === 'IN_PROGRESS')
  )

  if (!pickup.length) throw createError({ statusCode: 409, statusMessage: 'Ordern har ingen upphämtning att markera' })

  const result = await shopifyAdminGraphql(`#graphql
    mutation Portal2PickupReady($input: FulfillmentOrderLineItemsPreparedForPickupInput!) {
      fulfillmentOrderLineItemsPreparedForPickup(input: $input) { userErrors { message } }
    }
  `, { input: { lineItemsByFulfillmentOrder: pickup.map((fo: any) => ({ fulfillmentOrderId: fo.id })) } })

  const errors = result.fulfillmentOrderLineItemsPreparedForPickup?.userErrors ?? []
  if (errors.length) throw createError({ statusCode: 502, statusMessage: errors.map((e: any) => e.message).join(', ') })

  return { ready: true }
})
