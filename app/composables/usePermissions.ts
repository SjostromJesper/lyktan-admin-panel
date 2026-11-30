type Section = 'members' | 'staff' | 'schedule' | 'orders' | 'bookings' | 'company' | 'products' | 'analytics' | 'store_credit' | 'kortinkop' | 'events' | 'scan' | 'webshop_orders'
type AccessLevel = 'none' | 'view' | 'edit'

const levelFor = (user: any, section: Section): AccessLevel => {
  if (user?.isSuperAdmin) return 'edit'
  return user?.permissions?.[section] ?? 'none'
}

export const usePermissions = () => {
  const { user } = useUserSession()

  const membersAccess = computed(() => levelFor(user.value, 'members'))
  const staffAccess = computed(() => levelFor(user.value, 'staff'))
  const scheduleAccess = computed(() => levelFor(user.value, 'schedule'))
  const ordersAccess = computed(() => levelFor(user.value, 'orders'))
  const bookingsAccess = computed(() => levelFor(user.value, 'bookings'))
  const companyAccess = computed(() => levelFor(user.value, 'company'))
  const productsAccess = computed(() => levelFor(user.value, 'products'))
  const analyticsAccess = computed(() => levelFor(user.value, 'analytics'))
  const storeCreditAccess = computed(() => levelFor(user.value, 'store_credit'))
  const kortinkopAccess = computed(() => levelFor(user.value, 'kortinkop'))
  const eventsAccess = computed(() => levelFor(user.value, 'events'))
  const scanAccess = computed(() => levelFor(user.value, 'scan'))
  const webshopOrdersAccess = computed(() => levelFor(user.value, 'webshop_orders'))

  return {
    isSuperAdmin: computed(() => Boolean((user.value as any)?.isSuperAdmin)),
    // Set by the server (server/plugins/portal2Session.ts).
    canUsePortal2: computed(() => Boolean((user.value as any)?.portal2)),
    membersAccess,
    staffAccess,
    scheduleAccess,
    ordersAccess,
    bookingsAccess,
    companyAccess,
    canViewMembers: computed(() => membersAccess.value !== 'none'),
    canEditMembers: computed(() => membersAccess.value === 'edit'),
    canViewStaff: computed(() => staffAccess.value !== 'none'),
    canEditStaff: computed(() => staffAccess.value === 'edit'),
    canViewSchedule: computed(() => scheduleAccess.value !== 'none'),
    canEditSchedule: computed(() => scheduleAccess.value === 'edit'),
    canViewOrders: computed(() => ordersAccess.value !== 'none'),
    canEditOrders: computed(() => ordersAccess.value === 'edit'),
    canViewBookings: computed(() => bookingsAccess.value !== 'none'),
    canEditBookings: computed(() => bookingsAccess.value === 'edit'),
    canViewCompany: computed(() => companyAccess.value !== 'none'),
    canEditCompany: computed(() => companyAccess.value === 'edit'),
    canViewProducts: computed(() => productsAccess.value !== 'none'),
    canEditProducts: computed(() => productsAccess.value === 'edit'),
    canViewAnalytics: computed(() => analyticsAccess.value !== 'none'),
    canEditAnalytics: computed(() => analyticsAccess.value === 'edit'),
    canViewStoreCredit: computed(() => storeCreditAccess.value !== 'none'),
    canEditStoreCredit: computed(() => storeCreditAccess.value === 'edit'),
    kortinkopAccess,
    canViewKortinkop: computed(() => kortinkopAccess.value !== 'none'),
    canEditKortinkop: computed(() => kortinkopAccess.value === 'edit'),
    eventsAccess,
    scanAccess,
    canViewScan: computed(() => scanAccess.value !== 'none'),
    canEditScan: computed(() => scanAccess.value === 'edit'),
    webshopOrdersAccess,
    canViewWebshopOrders: computed(() => webshopOrdersAccess.value !== 'none'),
    canEditWebshopOrders: computed(() => webshopOrdersAccess.value === 'edit'),
    canViewEvents: computed(() => eventsAccess.value !== 'none'),
    canEditEvents: computed(() => eventsAccess.value === 'edit')
  }
}
