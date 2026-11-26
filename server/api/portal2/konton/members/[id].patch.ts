// Portal 2.0 — ändra namn, e-post och telefon. E-posten är kundens inloggning: lägg in den för att en medlem
// utan konto ska kunna logga in och få sina XP.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const id = getRouterParam(event, 'id')!
  const fields = portal2ParseContact((await readBody(event)) ?? {}, true)
  if (!Object.keys(fields).length) throw createError({ statusCode: 400, statusMessage: 'Inget att ändra' })

  const supabase = useSupabaseAdmin()
  await portal2AssertContactFree(supabase, { email: fields.email as string | null | undefined, phone: fields.phone as string | null | undefined }, id)

  const { data, error } = await supabase.from('members').update(fields).eq('id', id).select('id').maybeSingle()
  if (error) {
    if ((error as any).code === '23505') throw createError({ statusCode: 409, statusMessage: 'E-posten används redan av en annan medlem.' })
    throw createError({ statusCode: 500, statusMessage: error.message })
  }
  if (!data) throw createError({ statusCode: 404, statusMessage: 'Medlemmen finns inte' })
  return { ok: true }
})
