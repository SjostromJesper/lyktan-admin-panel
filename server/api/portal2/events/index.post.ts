// Portal 2.0 — create an event: a Shopify product tagged "event" with the date/time metafield,
// the ticket price and the number of seats as stock. Saved as DRAFT unless publish=true.
// Optionally reserves tables for the date (a one_off_events row, so bookings close those tables).
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'events', 'edit')

  const body = (await readBody(event)) ?? {}
  const title = String(body.title ?? '').trim()
  const description = String(body.description ?? '').trim()
  const date = String(body.date ?? '')
  const time = String(body.time ?? '')
  const endTime = String(body.endTime ?? '')
  const priceKr = Number(body.priceKr)
  const seats = Number(body.seats)
  const tableIds: string[] = Array.isArray(body.tableIds) ? body.tableIds.map(String).filter((t) => /^[0-9a-f-]{36}$/i.test(t)) : []
  const publish = body.publish === true

  if (!title) throw createError({ statusCode: 400, statusMessage: 'Titel saknas' })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt datum eller tid' })
  if (!Number.isFinite(priceKr) || priceKr < 0) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt pris' })
  if (!Number.isInteger(seats) || seats < 1 || seats > 500) throw createError({ statusCode: 400, statusMessage: 'Antal platser ska vara 1–500' })
  if (tableIds.length && !/^\d{2}:\d{2}$/.test(endTime)) throw createError({ statusCode: 400, statusMessage: 'Ange sluttid för att reservera bord' })
  if (publish && !description) throw createError({ statusCode: 400, statusMessage: 'Beskrivning krävs för att publicera' })

  for (const tableId of tableIds) {
    const clash = await portal2FindClash(tableId, date, time, endTime)
    if (clash) throw createError({ statusCode: 409, statusMessage: clash })
  }

  const product = await portal2CreateEventProduct({ title, description, date, time, priceKr, seats, publish })
  const warnings = [...product.warnings]

  if (tableIds.length) {
    const { error } = await useSupabaseAdmin().from('one_off_events').insert({ name: title, event_date: date, start_time: time, end_time: endTime, table_ids: tableIds, active: true })
    if (error) warnings.push(`Borden kunde inte reserveras: ${error.message}`)
  }

  setResponseStatus(event, 201)
  return { productId: product.productId, published: product.published, warnings, createdBy: user.email }
})
