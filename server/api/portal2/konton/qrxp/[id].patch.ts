// Portal 2.0 — stäng en QR-kod i förtid. De som redan hämtat XP behåller den. Går inte att öppna igen;
// skapa en ny kod i stället, så att en kod aldrig gäller längre än 3 timmar.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt id' })

  const { error } = await useSupabaseAdmin().from('xp_codes').update({ active: false }).eq('id', id)
  if (error) throw portal2QrXpError(error.message)
  return { ok: true }
})
