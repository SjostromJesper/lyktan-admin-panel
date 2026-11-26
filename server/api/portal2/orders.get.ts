// Portal 2.0 — order list (read-only). Paid, non-cancelled orders that are
// physical shipments or in-store pickups. Membership purchases (handled by a
// webhook) and pure event-ticket orders are left out, same as the old
// Webshop-ordrar page treats them as not-for-packing.

type OrderNode = {
  id: string
  legacyResourceId: string
  name: string
  createdAt: string
  cancelledAt: string | null
  displayFulfillmentStatus: string
  totalPriceSet: { shopMoney: { amount: string } }
  paymentGatewayNames: string[]
  customer: { firstName: string | null, lastName: string | null } | null
  shippingAddress: { name: string | null, address1: string | null, address2: string | null, zip: string | null, city: string | null, country: string | null } | null
  shippingLines: { nodes: { title: string }[] }
  fulfillmentOrders: { nodes: { deliveryMethod: { methodType: string } | null, assignedLocation: { name: string, location: { localPickupSettingsV2: { pickupTime: string } | null } | null } | null }[] }
  customAttributes: { key: string, value: string }[]
  lineItems: { nodes: { title: string, variantTitle: string | null, quantity: number, product: { tags: string[] } | null }[] }
}

// Shopify reports gateways as snake_case handles ("shopify_payments").
const gatewayLabel = (name: string) => {
  const spaced = name.replace(/_/g, ' ').trim()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export default defineEventHandler(async (event) => {
  await requireAccess(event, 'webshop_orders', 'view')

  const data = await shopifyAdminGraphql(`#graphql
    query Portal2Orders {
      orders(first: 100, sortKey: CREATED_AT, reverse: true, query: "financial_status:paid") {
        nodes {
          id
          legacyResourceId
          name
          createdAt
          cancelledAt
          displayFulfillmentStatus
          totalPriceSet { shopMoney { amount } }
          paymentGatewayNames
          customer { firstName lastName }
          shippingAddress { name address1 address2 zip city country }
          shippingLines(first: 3) { nodes { title } }
          fulfillmentOrders(first: 5) { nodes { deliveryMethod { methodType } assignedLocation { name location { localPickupSettingsV2 { pickupTime } } } } }
          customAttributes { key value }
          lineItems(first: 30) { nodes { title variantTitle quantity product { tags } } }
        }
      }
    }
  `)

  const nodes: OrderNode[] = data.orders?.nodes ?? []

  const orders = nodes
    .filter((o) => !o.cancelledAt)
    .filter((o) => !o.customAttributes.some((a) => a.key === 'member_purchase' && a.value === 'true'))
    .filter((o) => !o.lineItems.nodes.every((li) => li.product?.tags?.includes('event')))
    // Table-booking deposits ("Bordsbokning - Förskott") are not goods to pack.
    .filter((o) => !o.lineItems.nodes.every((li) => /^bordsbokning/i.test(li.title)))
    // Physical deliveries only: shipping or pickup. Booking deposits and event tickets have
    // delivery method NONE; a manually created order without a shipping line still counts.
    .filter((o) => o.shippingLines.nodes.length > 0 || o.fulfillmentOrders.nodes.some((fo) => fo.deliveryMethod && fo.deliveryMethod.methodType !== 'NONE'))
    .map((o) => {
      const shippingTitle = o.shippingLines.nodes[0]?.title ?? null
      const pickup = o.fulfillmentOrders.nodes.some((fo) => fo.deliveryMethod?.methodType === 'PICK_UP')
        || /hämt|pickup|butik/i.test(shippingTitle ?? '')
      const address = o.shippingAddress
      const customerName = address?.name
        || [o.customer?.firstName, o.customer?.lastName].filter(Boolean).join(' ')
        || null

      return {
        id: o.legacyResourceId,
        name: o.name,
        createdAt: o.createdAt,
        shipped: o.displayFulfillmentStatus === 'FULFILLED',
        fulfillmentStatus: o.displayFulfillmentStatus,
        customerName,
        totalKr: Math.round(Number(o.totalPriceSet.shopMoney.amount)),
        delivery: pickup ? 'Hämtas i butik' : (shippingTitle ?? 'Leverans'),
        pickup,
        // Shopify can only prepare a pickup at a location that has local pickup enabled.
        // Null = fine; otherwise the name of the location that lacks it.
        pickupBlockedAt: pickup && o.displayFulfillmentStatus !== 'IN_PROGRESS' && o.fulfillmentOrders.nodes.some((fo) => fo.assignedLocation && !fo.assignedLocation.location?.localPickupSettingsV2)
          ? (o.fulfillmentOrders.nodes.find((fo) => !fo.assignedLocation?.location?.localPickupSettingsV2)?.assignedLocation?.name ?? 'okänd plats')
          : null,
        // After "ready for pickup" Shopify moves the order to IN_PROGRESS until it is collected.
        ready: pickup && o.displayFulfillmentStatus === 'IN_PROGRESS',
        address: address && !pickup
          ? [address.address1, address.address2, [address.zip, address.city].filter(Boolean).join(' '), address.country].filter(Boolean)
          : [],
        payment: o.paymentGatewayNames[0] ? gatewayLabel(o.paymentGatewayNames[0]) : null,
        items: o.lineItems.nodes.map((li) => ({
          title: li.title,
          variant: li.variantTitle && li.variantTitle !== 'Default Title' ? li.variantTitle : null,
          quantity: li.quantity
        })),
        shopifyUrl: portal2AdminUrl(`orders/${o.legacyResourceId}`)
      }
    })

  return { orders }
})
