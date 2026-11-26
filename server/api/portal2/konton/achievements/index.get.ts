// Portal 2.0 — alla achievements med antal utdelade och QR-koder.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'view')
  const supabase = useSupabaseAdmin()

  const [ach, codes, awards, skills] = await Promise.all([
    supabase.from('achievements').select('*').order('sort').order('created_at'),
    supabase.from('achievement_codes').select('*').order('created_at'),
    supabase.from('member_achievements').select('achievement_id'),
    supabase.from('skills').select('id, name, active').order('sort')
  ])

  if (ach.error) {
    if (/achievements|schema cache|does not exist/i.test(ach.error.message)) return { migrated: false, achievements: [], skills: [] }
    throw createError({ statusCode: 500, statusMessage: ach.error.message })
  }

  const awarded = new Map<string, number>()
  for (const r of (awards.data ?? []) as any[]) awarded.set(r.achievement_id, (awarded.get(r.achievement_id) ?? 0) + 1)
  const codesBy = new Map<string, any[]>()
  for (const c of (codes.data ?? []) as any[]) codesBy.set(c.achievement_id, [...(codesBy.get(c.achievement_id) ?? []), c])

  return {
    migrated: true,
    achievements: ((ach.data ?? []) as any[]).map((a) => ({
      id: a.id, key: a.key, name: a.name, description: a.description, kind: a.kind,
      ruleType: a.rule_type, ruleThreshold: a.rule_threshold, ruleSkillId: a.rule_skill_id,
      filterType: a.filter_type ?? null, filterValue: a.filter_value ?? null, filterLabel: a.filter_label ?? null, ruleMeasure: a.rule_measure ?? 'units',
      rewardXp: a.reward_xp, rewardSkillId: a.reward_skill_id, hidden: a.hidden,
      availableFrom: a.available_from, availableUntil: a.available_until, maxAwards: a.max_awards, active: a.active,
      awarded: awarded.get(a.id) ?? 0,
      codes: (codesBy.get(a.id) ?? []).map((c) => ({ id: c.id, code: c.code, label: c.label, validFrom: c.valid_from, validUntil: c.valid_until, maxUses: c.max_uses, uses: c.uses, active: c.active }))
    })),
    skills: (skills.data ?? [])
  }
})
