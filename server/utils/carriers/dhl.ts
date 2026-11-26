// DHL Freight Sweden — STUB. Waiting for API credentials from DHL Freight Sweden.
import type { CarrierAdapter } from './types'

const notReady = () => {
  throw createError({ statusCode: 501, statusMessage: 'DHL Freight är inte kopplat än (väntar på API-uppgifter).' })
}

export const dhl: CarrierAdapter = {
  id: 'dhl',
  label: 'DHL Freight',
  // TODO(dhl): replace with the real variable names once DHL has delivered the API details.
  missingEnv: () => ['DHL_API_KEY (ej definierat än)'],
  createShipment: async () => notReady(),
  getServicePoints: async () => [],
  createReturn: async () => notReady()
}
