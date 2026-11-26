// Portal 2.0 — ändra en achievement.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const id = getRouterParam(event, 'id')!
  const fields = portal2ParseAchievement((await readBody(event)) ?? {}, true)
  if (!Object.keys(fields).length) throw createError({ statusCode: 400, statusMessage: 'Inget att ändra' })

  const { data, error } = await useSupabaseAdmin().from('achievements').update(fields).eq('id', id).select('id').maybeSingle()
  if (error) throw portal2KontonError(error.message)
  if (!data) throw createError({ statusCode: 404, statusMessage: 'Achievementen finns inte' })

  return { ok: true }
})
