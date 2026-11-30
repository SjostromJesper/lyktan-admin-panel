// Portal 2.0 — skapa en QR-kod för XP. Den gäller i 3 timmar från nu och en gång per konto.
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'members', 'edit')
  const body = (await readBody(event)) ?? {}
  const supabase = useSupabaseAdmin()

  const skillId = String(body.skillId ?? '').trim()
  const xp = Number(body.xp)
  if (!Number.isInteger(xp) || xp < 1 || xp > 10000) throw createError({ statusCode: 400, statusMessage: 'Ange hur många XP (1–10 000)' })

  const { data: skill } = await supabase.from('skills').select('id, name, active').eq('id', skillId).maybeSingle()
  if (!skill || !(skill as any).active) throw createError({ statusCode: 400, statusMessage: 'Välj vilket spel XP:n gäller' })

  const title = String(body.title ?? '').trim().slice(0, 80) || `${(skill as any).name}-event`

  const { data, error } = await supabase
    .from('xp_codes')
    .insert({ code: portal2RandomCode(16), title, skill_id: skillId, xp, created_by: user.email })
    .select('id, code, title, skill_id, xp, active, created_by, created_at, expires_at')
    .single()
  if (error) throw portal2QrXpError(error.message)

  setResponseStatus(event, 201)
  return { code: portal2QrCode(data, 0) }
})
