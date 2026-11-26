// Portal 2.0 — lists Shipmondo's products (product_code) so the right codes can be put in SHIPMONDO_PRODUCT_*.
import { portal2ShipmondoFetch, shipmondo } from '../../../utils/carriers/shipmondo'

export default defineEventHandler(async (event) => {
  await requireAccess(event, 'webshop_orders', 'edit')
  const missing = shipmondo.missingEnv()
  if (missing.length) throw createError({ statusCode: 409, statusMessage: `Shipmondo är inte konfigurerat. Saknas: ${missing.join(', ')}` })

  const query = getQuery(event)
  const carrier = typeof query.carrier === 'string' && /^[a-z_]+$/i.test(query.carrier) ? query.carrier : 'postnord'
  const products = await portal2ShipmondoFetch(`/products?carrier_code=${carrier}&sender_country_code=SE&receiver_country_code=SE&per_page=100`)
  return { products: (Array.isArray(products) ? products : []).map((p: any) => ({ code: p.code, name: p.name, servicePoint: p.service_point_available ? (p.service_point_required ? 'krävs' : 'valfritt') : 'nej', ownAgreement: !!p.own_agreement_available })) }
})
