// Portal 2.0 — ny belöning (upplåsning) för ett spel, eller för kontots level om skillId saknas.
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'members', 'edit')
  const fields = portal2ParseReward((await readBody(event)) ?? {})

  const { data, error } = await useSupabaseAdmin().from('rewards').insert({ ...fields, created_by: user.email }).select('id').single()
  if (error) throw portal2KontonError(error.message)

  setResponseStatus(event, 201)
  return { id: (data as any).id }
})
