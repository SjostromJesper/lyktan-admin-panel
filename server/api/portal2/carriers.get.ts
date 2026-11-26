// Portal 2.0 — which carriers are ready to book shipments (without exposing any secret).
import { portal2Carriers } from '../../utils/carriers'
import { portal2ShipmondoEnvironment } from '../../utils/carriers/shipmondo'

export default defineEventHandler(async (event) => {
  await requireAccess(event, 'webshop_orders', 'view')

  return {
    carriers: Object.values(portal2Carriers).map((c) => ({
      id: c.id,
      label: c.label,
      configured: c.missingEnv().length === 0,
      missingEnv: c.missingEnv(),
      environment: c.id === 'shipmondo' ? portal2ShipmondoEnvironment() : null
    }))
  }
})
