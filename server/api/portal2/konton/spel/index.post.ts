// Portal 2.0 — nytt spel = ny skill. Id (slug) skapas av namnet; utseende väljs ur paletten om inget anges.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'edit')
  const body = (await readBody(event)) ?? {}
  const supabase = useSupabaseAdmin()

  const { data: existing, error: listError } = await supabase.from('skills').select('id, sort')
  if (listError) throw portal2KontonError(listError.message)
  const rows = (existing ?? []) as any[]

  const name = String(body.name ?? '').trim()
  const base = portal2SkillSlug(name)
  if (!name || base.length < 2) throw createError({ statusCode: 400, statusMessage: 'Ge spelet ett namn (minst två bokstäver)' })

  const taken = new Set(rows.map((r) => r.id))
  let id = base
  for (let n = 2; taken.has(id); n++) id = `${base}${n}`

  const [bg, fg] = PALETTE[rows.length % PALETTE.length]!
  const fields = portal2ParseSkill({
    name,
    abbr: body.abbr || name.replace(/[^A-Za-zÅÄÖåäö]/g, '').slice(0, 3),
    bg: body.bg || bg, fg: body.fg || fg,
    keywords: body.keywords ?? [name],
    sort: Math.max(0, ...rows.map((r) => Number(r.sort))) + 10
  })

  const { error } = await supabase.from('skills').insert({ id, ...fields })
  if (error) throw portal2KontonError(error.message)

  setResponseStatus(event, 201)
  return { id }
})
