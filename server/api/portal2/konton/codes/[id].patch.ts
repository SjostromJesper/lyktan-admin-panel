// Portal 2.0 — ändra en QR-kod (namn, fönster, max antal, av/på).
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const fields = portal2ParseCode((await readBody(event)) ?? {}, true)
  if (!Object.keys(fields).length) throw createError({ statusCode: 400, statusMessage: 'Inget att ändra' })

  const { error } = await useSupabaseAdmin().from('achievement_codes').update(fields).eq('id', getRouterParam(event, 'id')!)
  if (error) throw portal2KontonError(error.message)
  return { ok: true }
})
