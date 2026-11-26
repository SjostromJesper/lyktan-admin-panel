// Portal 2.0 — the customer collected the order: mark it fulfilled (no extra e-mail).
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'webshop_orders', 'edit')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^\d+$/.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt order-id' })

  await fulfillOrder(`gid://shopify/Order/${id}`)

  return { fulfilled: true }
})
