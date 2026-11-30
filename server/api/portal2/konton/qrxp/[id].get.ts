// Portal 2.0 — en QR-kod och vilka som har hämtat XP med den.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'view')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt id' })

  const supabase = useSupabaseAdmin()
  const { data, error } = await supabase.from('xp_codes').select('id, code, title, skill_id, xp, active, created_by, created_at, expires_at').eq('id', id).maybeSingle()
  if (error) throw portal2QrXpError(error.message)
  if (!data) throw createError({ statusCode: 404, statusMessage: 'Koden finns inte' })

  const claims = (await portal2QrClaims(supabase, [id])).get(id) ?? []
  const names = new Map<string, string>()
  if (claims.length) {
    const { data: members } = await supabase.from('members').select('id, first_name, last_name').in('id', claims.map((c) => c.memberId))
    for (const m of (members ?? []) as any[]) names.set(m.id, `${m.first_name} ${m.last_name}`.trim() || '(namnlös)')
  }

  return { code: portal2QrCode(data, claims.length), claims: claims.map((c) => ({ name: names.get(c.memberId) ?? '(borttagen)', at: c.at })) }
})
