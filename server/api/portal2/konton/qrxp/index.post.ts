// Portal 2.0 — skapa en QR-kod för XP. Den gäller en gång per konto, i valt antal timmar från nu (förvalt 3).
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'members', 'edit')
  const body = (await readBody(event)) ?? {}
  const supabase = useSupabaseAdmin()

  const skillId = String(body.skillId ?? '').trim()
  const xp = Number(body.xp)
  if (!Number.isInteger(xp) || xp < 1 || xp > 10000) throw createError({ statusCode: 400, statusMessage: 'Ange hur många XP (1–10 000)' })

  const hours = body.hours === undefined || body.hours === '' ? 3 : Number(body.hours)
  if (!(hours >= 0.5 && hours <= 24)) throw createError({ statusCode: 400, statusMessage: 'Välj en giltighetstid mellan 0,5 och 24 timmar' })

  const { data: skill } = await supabase.from('skills').select('id, name, active').eq('id', skillId).maybeSingle()
  if (!skill || !(skill as any).active) throw createError({ statusCode: 400, statusMessage: 'Välj vilket spel XP:n gäller' })

  const title = String(body.title ?? '').trim().slice(0, 80) || `${(skill as any).name}-event`

  const { data, error } = await supabase
    .from('xp_codes')
    .insert({ code: portal2RandomCode(16), title, skill_id: skillId, xp, created_by: user.email, expires_at: new Date(Date.now() + hours * 3600000).toISOString() })
    .select('id, code, title, skill_id, xp, active, created_by, created_at, expires_at')
    .single()
  if (error) throw portal2QrXpError(error.message)

  setResponseStatus(event, 201)
  return { code: portal2QrCode(data, 0) }
})
