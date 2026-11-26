const ROUTE_PERMISSIONS: Record<string, 'canViewMembers' | 'canViewStaff' | 'canViewSchedule' | 'canViewOrders' | 'canViewBookings' | 'canViewCompany' | 'canViewProducts' | 'canViewAnalytics' | 'canViewStoreCredit' | 'canViewKortinkop' | 'canViewEvents' | 'canViewScan' | 'canViewWebshopOrders'> = {
  '/medlemmar': 'canViewMembers',
  '/personal': 'canViewStaff',
  '/schema': 'canViewSchedule',
  '/bestallningar': 'canViewOrders',
  '/webshop-ordrar': 'canViewWebshopOrders',
  '/bordsbokning': 'canViewBookings',
  '/foretag': 'canViewCompany',
  '/produkter': 'canViewProducts',
  '/analytics': 'canViewAnalytics',
  '/store-credit': 'canViewStoreCredit',
  '/kortinkop': 'canViewKortinkop',
  '/event': 'canViewEvents',
  '/skanning': 'canViewScan',
  '/singlar': 'canViewScan'
}

export default defineNuxtRouteMiddleware((to) => {
  const { loggedIn } = useUserSession()

  if (to.path === '/login') {
    return
  }

  if (!loggedIn.value) {
    return navigateTo('/login')
  }

  // Portal 2.0 is for the owner's account only (the API is closed by server/middleware/portal2Access.ts).
  // Lower-cased because the router also matches /Portal-2.
  const path = to.path.toLowerCase()
  if ((path === '/portal-2' || path.startsWith('/portal-2/')) && !usePermissions().isSuperAdmin.value) {
    return navigateTo('/')
  }

  const requiredPermission = ROUTE_PERMISSIONS[to.path]

  if (requiredPermission) {
    const { canViewMembers, canViewStaff, canViewSchedule, canViewOrders, canViewBookings, canViewCompany, canViewProducts, canViewAnalytics, canViewStoreCredit, canViewKortinkop, canViewEvents, canViewScan, canViewWebshopOrders } = usePermissions()
    const has = { canViewMembers, canViewStaff, canViewSchedule, canViewOrders, canViewBookings, canViewCompany, canViewProducts, canViewAnalytics, canViewStoreCredit, canViewKortinkop, canViewEvents, canViewScan, canViewWebshopOrders }[requiredPermission]

    if (!has.value) {
      return navigateTo('/')
    }
  }
})
