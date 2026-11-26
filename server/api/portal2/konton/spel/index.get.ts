// Portal 2.0 — spel (skills) med belöningar och hur många som har XP i dem.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'view')
  const supabase = useSupabaseAdmin()

  const [skills, rewards, xp] = await Promise.all([
    supabase.from('skills').select('*').order('sort'),
    supabase.from('rewards').select('*').order('min_level'),
    supabase.from('member_skill_xp').select('skill_id, xp')
  ])

  if (skills.error) throw createError({ statusCode: 500, statusMessage: skills.error.message })
  if (rewards.error) {
    if (/rewards|schema cache|does not exist/i.test(rewards.error.message)) return { migrated: false, skills: [], rewards: [], palette: PALETTE }
    throw createError({ statusCode: 500, statusMessage: rewards.error.message })
  }

  const stats = new Map<string, { members: number, xp: number }>()
  for (const r of (xp.data ?? []) as any[]) {
    if (!(Number(r.xp) > 0)) continue
    const s = stats.get(r.skill_id) ?? { members: 0, xp: 0 }
    stats.set(r.skill_id, { members: s.members + 1, xp: s.xp + Number(r.xp) })
  }

  return {
    migrated: true,
    palette: PALETTE,
    skills: ((skills.data ?? []) as any[]).map((s) => ({
      id: s.id, name: s.name, abbr: s.abbr, bg: s.bg, fg: s.fg, keywords: s.keywords ?? [], active: s.active, sort: s.sort,
      members: stats.get(s.id)?.members ?? 0, xp: stats.get(s.id)?.xp ?? 0
    })),
    rewards: ((rewards.data ?? []) as any[]).map((r) => ({
      id: r.id, skillId: r.skill_id, minLevel: r.min_level, name: r.name, description: r.description,
      shopifyProductId: r.shopify_product_id, shopifyProductTitle: r.shopify_product_title, active: r.active
    }))
  }
})
