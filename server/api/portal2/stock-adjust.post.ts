// Portal 2.0 — change stock of one variant by a delta (never an absolute value).
// "Idag" debounces clicks and sends the summed delta; the product page sends the
// difference between the typed count and the count it loaded.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'products', 'edit')

  const body = await readBody<{ inventoryItemId?: string, delta?: number }>(event)
  const inventoryItemId = String(body?.inventoryItemId ?? '')
  const delta = Number(body?.delta)

  if (!/^gid:\/\/shopify\/InventoryItem\/\d+$/.test(inventoryItemId)) {
    throw createError({ statusCode: 400, statusMessage: 'Ogiltigt lager-id' })
  }

  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1000) {
    throw createError({ statusCode: 400, statusMessage: 'Lagret kan ändras med högst 1000 st åt gången' })
  }

  const quantity = await portal2AdjustStock(inventoryItemId, delta)
  portal2InvalidateCatalog() // produktlistan ska visa det nya saldot direkt

  return { quantity }
})
