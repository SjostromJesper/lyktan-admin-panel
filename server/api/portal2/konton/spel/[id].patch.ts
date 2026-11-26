// Portal 2.0 — ändra ett spel (namn, utseende, nyckelord, arkiverat).
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const fields = portal2ParseSkill((await readBody(event)) ?? {}, true)
  if (!Object.keys(fields).length) throw createError({ statusCode: 400, statusMessage: 'Inget att ändra' })

  const { data, error } = await useSupabaseAdmin().from('skills').update(fields).eq('id', getRouterParam(event, 'id')!).select('id').maybeSingle()
  if (error) throw portal2KontonError(error.message)
  if (!data) throw createError({ statusCode: 404, statusMessage: 'Spelet finns inte' })
  return { ok: true }
})
