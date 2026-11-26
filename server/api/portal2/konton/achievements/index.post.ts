// Portal 2.0 — skapa en achievement.
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'members', 'edit')
  const fields = portal2ParseAchievement((await readBody(event)) ?? {})

  const { data, error } = await useSupabaseAdmin().from('achievements').insert({ ...fields, created_by: user.email, sort: 100 }).select('id').single()
  if (error) throw portal2KontonError(error.message)

  setResponseStatus(event, 201)
  return { id: (data as any).id }
})
