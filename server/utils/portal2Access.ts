// Who may open Portal 2.0: the owner, plus active staff with the "Portal 2.0" box ticked under Personal
// (staff.portal2_access, migration 0063). Only the owner can tick it. Looked up on every call, so a change
// applies at once, and any lookup failure keeps the door closed.
export const portal2Allowed = async (email: string | null | undefined): Promise<boolean> => {
  const value = String(email ?? '').trim().toLowerCase()
  if (!value) return false
  if (value === SUPER_ADMIN_EMAIL) return true

  try {
    const { data, error } = await useSupabaseAdmin().from('staff').select('active, portal2_access').eq('email', value).maybeSingle()
    if (error) return false

    return Boolean((data as any)?.active && (data as any)?.portal2_access)
  } catch {
    return false
  }
}
