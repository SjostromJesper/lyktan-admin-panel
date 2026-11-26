// Portal 2.0 — sök medlemmar (namn, e-post eller telefon) med level och kontostatus.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'view')
  const supabase = useSupabaseAdmin()
  const q = String(getQuery(event).q ?? '').trim().toLowerCase()
  const filter = String(getQuery(event).filter ?? '')
  const today = new Date().toISOString().slice(0, 10)

  const { data, error } = await supabase.from('members').select('id, first_name, last_name, email, phone, status, auth_user_id, tier, expiry_date, created_at').order('created_at', { ascending: false }).limit(2000)
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })

  const digits = portal2PhoneDigits(q)
  let rows = ((data ?? []) as any[]).filter((m) => {
    if (filter === 'noemail' && m.email) return false
    if (filter === 'pending' && m.status !== 'pending') return false
    if (filter === 'nolink' && m.auth_user_id) return false
    if (filter === 'members' && !(m.tier && m.expiry_date >= today)) return false
    if (!q) return true
    const name = `${m.first_name} ${m.last_name}`.toLowerCase()
    return name.includes(q) || String(m.email ?? '').toLowerCase().includes(q) || (digits.length >= 3 && portal2PhoneDigits(m.phone).includes(digits))
  })
  const total = rows.length
  rows = rows.slice(0, 60)

  // Level för de som visas (vyn finns efter migration 0054; saknas den visas level som tom).
  const ids = rows.map((m) => m.id)
  const levels = ids.length ? await supabase.from('member_levels').select('member_id, level, level_xp').in('member_id', ids) : { data: [] as any[] }
  const levelBy = new Map(((levels.data ?? []) as any[]).map((l) => [l.member_id, l]))

  return {
    total,
    members: rows.map((m) => ({
      id: m.id, name: `${m.first_name} ${m.last_name}`.trim(), email: m.email, phone: m.phone, status: m.status, linked: Boolean(m.auth_user_id),
      tier: m.tier, expiryDate: m.expiry_date, activeMember: Boolean(m.tier && m.expiry_date >= today),
      level: levelBy.get(m.id)?.level ?? null, levelXp: levelBy.get(m.id)?.level_xp ?? null
    }))
  }
})
