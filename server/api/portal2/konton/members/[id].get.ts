// Portal 2.0 — en medlem: uppgifter, level, spel, achievements, historik och köp.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'view')
  const id = getRouterParam(event, 'id')!
  const supabase = useSupabaseAdmin()

  const { data: m, error } = await supabase.from('members').select('id, first_name, last_name, email, phone, birth_year, status, auth_user_id, consent_at, marketing_opt_in, tier, expiry_date, renewed_at, created_at').eq('id', id).maybeSingle()
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })
  if (!m) throw createError({ statusCode: 404, statusMessage: 'Medlemmen finns inte' })

  const [levels, skills, awards, history, purchases, bookings] = await Promise.all([
    supabase.from('member_levels').select('level, level_xp, skills_xp').eq('member_id', id).maybeSingle(),
    supabase.from('member_skill_levels').select('skill_id, skill_name, sort, xp, level').eq('member_id', id).order('sort'),
    supabase.from('member_achievements').select('achievement_id, source, awarded_at, achievements(name)').eq('member_id', id).order('awarded_at', { ascending: false }),
    supabase.from('xp_events').select('id, skill_id, source, xp, note, created_by, created_at').eq('member_id', id).order('created_at', { ascending: false }).limit(40),
    supabase.from('purchase_lines').select('quantity, amount_cents, refunded_quantity').eq('member_id', id),
    supabase.from('bookings').select('id', { count: 'exact', head: true }).eq('member_id', id)
  ])

  const today = new Date().toISOString().slice(0, 10)
  const lines = (purchases.data ?? []) as any[]

  return {
    member: {
      id: m.id, firstName: m.first_name, lastName: m.last_name, email: m.email, phone: m.phone, birthYear: m.birth_year, status: m.status, linked: Boolean((m as any).auth_user_id),
      consentAt: m.consent_at, marketingOptIn: m.marketing_opt_in, tier: m.tier, expiryDate: m.expiry_date, activeMember: Boolean(m.tier && (m.expiry_date ?? '') >= today), createdAt: m.created_at
    },
    level: levels.data ? { level: (levels.data as any).level, levelXp: Number((levels.data as any).level_xp), skillsXp: Number((levels.data as any).skills_xp) } : null,
    skills: ((skills.data ?? []) as any[]).map((s) => ({ id: s.skill_id, name: s.skill_name, xp: Number(s.xp), level: s.level })),
    achievements: ((awards.data ?? []) as any[]).map((a) => ({ id: a.achievement_id, name: a.achievements?.name ?? 'Borttagen', source: a.source, awardedAt: a.awarded_at })),
    history: ((history.data ?? []) as any[]).map((h) => ({ id: h.id, skillId: h.skill_id, source: h.source, xp: h.xp, note: h.note, createdBy: h.created_by, createdAt: h.created_at })),
    purchases: { count: lines.length, totalKr: Math.round(lines.reduce((s, l) => s + Number(l.amount_cents) * (1 - Number(l.refunded_quantity) / Number(l.quantity)), 0)) / 100 },
    bookings: bookings.count ?? 0
  }
})
