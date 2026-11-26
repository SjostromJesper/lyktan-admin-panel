// MEMBERSHIP TEST is only for the super admin: it reads point-of-sale data and holds a connection to Yabie.
export const yabieRequireSuperAdmin = async (event: Parameters<typeof requireAdminSession>[0]) => {
  const user = await requireAdminSession(event)
  if (!user.isSuperAdmin) throw createError({ statusCode: 403, statusMessage: 'MEMBERSHIP TEST är bara öppet för huvudadmin.' })
  return user
}
