// Portal 2.0 — QR-koder för XP: spelen att välja bland och de senast skapade koderna.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'view')
  const supabase = useSupabaseAdmin()

  const [skills, codes] = await Promise.all([
    supabase.from('skills').select('id, name, active, sort').order('sort'),
    supabase.from('xp_codes').select('id, code, title, skill_id, xp, active, created_by, created_at, expires_at').order('created_at', { ascending: false }).limit(30)
  ])
  if (skills.error) throw createError({ statusCode: 500, statusMessage: skills.error.message })
  if (codes.error) throw portal2QrXpError(codes.error.message)

  const rows = (codes.data ?? []) as any[]
  const claims = await portal2QrClaims(supabase, rows.map((r) => r.id))

  return {
    skills: ((skills.data ?? []) as any[]).filter((s) => s.active).map((s) => ({ id: s.id as string, name: s.name as string })),
    codes: rows.map((r) => portal2QrCode(r, claims.get(r.id)?.length ?? 0))
  }
})
