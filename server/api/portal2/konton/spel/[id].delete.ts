// Portal 2.0 — ta bort ett spel. Går bara om ingen har XP i det; annars arkiveras det i stället.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const { error } = await useSupabaseAdmin().from('skills').delete().eq('id', getRouterParam(event, 'id')!)

  if (error) {
    if ((error as any).code === '23503') throw createError({ statusCode: 409, statusMessage: 'Spelet har XP och kan inte tas bort. Arkivera det i stället, så syns det bara för dem som har XP i det.' })
    throw portal2KontonError(error.message)
  }
  return { ok: true }
})
