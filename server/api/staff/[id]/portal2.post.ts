// Öppnar eller stänger Portal 2.0 för en person. Bara huvudadmin: den som har behörighet för Personal
// ska inte kunna ge sig själv tillgång.
export default defineEventHandler(async (event) => {
  const user = await requireAdminSession(event)

  if (!user.isSuperAdmin) {
    throw createError({ statusCode: 403, statusMessage: 'Bara huvudadmin kan ändra Portal 2.0-åtkomst' })
  }

  const id = getRouterParam(event, 'id')
  const body = await readBody<{ enabled?: unknown }>(event)

  if (!id || typeof body?.enabled !== 'boolean') {
    throw createError({ statusCode: 400, statusMessage: 'Ogiltig förfrågan' })
  }

  const query = useSupabaseAdmin().from('staff').update({ portal2_access: body.enabled }).eq('id', id)
  // Utan inloggning finns inget konto att öppna för.
  const { data, error } = await (body.enabled ? query.not('email', 'is', null) : query).select('id, portal2_access').maybeSingle()

  if (error) throw createError({ statusCode: 500, statusMessage: error.message })
  if (!data) throw createError({ statusCode: 409, statusMessage: 'Ge personen en inloggning först' })

  return { portal2Access: Boolean((data as any).portal2_access) }
})
