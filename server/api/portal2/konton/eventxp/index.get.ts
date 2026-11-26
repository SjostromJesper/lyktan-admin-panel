// Portal 2.0 — event-XP: spelen (för att välja skill) och de senast registrerade eventen.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'view')
  const supabase = useSupabaseAdmin()
  const since = new Date(Date.now() - 120 * 86400000).toISOString()

  const [skills, attend, wins] = await Promise.all([
    supabase.from('skills').select('id, name, abbr, bg, fg, keywords, active, sort').order('sort'),
    supabase.from('xp_events').select('event_ref, skill_id, note, xp, created_by, created_at').eq('source', 'event').like('event_ref', 'attend:%').gte('created_at', since).order('created_at', { ascending: false }).limit(1500),
    supabase.from('xp_events').select('event_ref').eq('source', 'bonus').like('event_ref', 'placement:%').gte('created_at', since).limit(1500)
  ])
  if (skills.error) throw createError({ statusCode: 500, statusMessage: skills.error.message })

  const winCount = new Map<string, number>()
  for (const w of (wins.data ?? []) as any[]) { const k = String(w.event_ref).replace(/^placement:/, ''); winCount.set(k, (winCount.get(k) ?? 0) + 1) }

  const groups = new Map<string, any>()
  for (const r of (attend.data ?? []) as any[]) {
    const key = String(r.event_ref).replace(/^attend:/, '')
    const g = groups.get(key) ?? { key, title: r.note, skillId: r.skill_id, xp: r.xp, createdBy: r.created_by, at: r.created_at, participants: 0, winners: winCount.get(key) ?? 0 }
    g.participants++
    groups.set(key, g)
  }

  return {
    defaults: PORTAL2_EVENT_XP,
    skills: ((skills.data ?? []) as any[]).filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, abbr: s.abbr, bg: s.bg, fg: s.fg, keywords: s.keywords ?? [] })),
    recent: [...groups.values()].slice(0, 30)
  }
})
