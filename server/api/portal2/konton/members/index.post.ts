// Portal 2.0 — starta ett konto åt en kund. Skapar en väntande medlem; XP kan samlas på den direkt.
// Kunden loggar in själv med e-posten (länken nedan) och godkänner villkoren, då kopplas kontot automatiskt.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const body = (await readBody(event)) ?? {}
  const fields = portal2ParseContact(body)
  if (!fields.email) throw createError({ statusCode: 400, statusMessage: 'E-post krävs för att kunden ska kunna logga in' })

  const supabase = useSupabaseAdmin()
  await portal2AssertContactFree(supabase, { email: fields.email as string, phone: fields.phone as string | null })

  const { data, error } = await supabase.from('members').insert({ ...fields, status: 'pending' }).select('id').single()
  if (error) {
    if ((error as any).code === '23505') throw createError({ statusCode: 409, statusMessage: 'E-posten används redan av en annan medlem.' })
    throw createError({ statusCode: 500, statusMessage: error.message })
  }

  const shop = String(useRuntimeConfig().public.shopUrl || 'https://butiklyktan.se').replace(/\/$/, '')
  setResponseStatus(event, 201)
  return { id: (data as any).id, inviteUrl: `${shop}/logga-in?epost=${encodeURIComponent(fields.email as string)}` }
})
