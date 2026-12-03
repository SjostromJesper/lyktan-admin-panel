export default defineEventHandler(async (event) => {
  const user = await requireAnyAccess(event, [{ section: 'staff' }, { section: 'schedule' }])

  const supabase = useSupabaseAdmin()

  const canSeeAccess = user.isSuperAdmin || user.permissions?.staff === 'edit' || user.permissions?.staff === 'view'
  const columns = canSeeAccess
    ? 'id, name, role, active, email, members_access, staff_access, schedule_access, orders_access, bookings_access, company_access, products_access, analytics_access, store_credit_access, kortinkop_access, events_access, scan_access, webshop_orders_access, created_at'
    : 'id, name, role, active, created_at'

  const { data, error } = await supabase
    .from('staff')
    .select(columns)
    .order('name', { ascending: true })

  if (error) {
    throw createError({ statusCode: 500, statusMessage: error.message })
  }

  let staff = (data ?? []) as any[]

  // Separat fråga så att listan fungerar även innan migration 0063 är körd.
  if (user.isSuperAdmin) {
    const { data: flags } = await supabase.from('staff').select('id, portal2_access')
    const open = new Set(((flags ?? []) as any[]).filter((f) => f.portal2_access).map((f) => f.id))
    staff = staff.map((person) => ({ ...person, portal2_access: open.has(person.id) }))
  }

  return { staff }
})
