// Portal 2.0 — vilka som har fått en achievement.
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'view')
  const id = getRouterParam(event, 'id')!
  const supabase = useSupabaseAdmin()

  const { data, error } = await supabase.from('member_achievements').select('member_id, source, awarded_by, note, awarded_at, code_id').eq('achievement_id', id).order('awarded_at', { ascending: false })
  if (error) throw portal2KontonError(error.message)

  const ids = ((data ?? []) as any[]).map((r) => r.member_id)
  const { data: members } = ids.length ? await supabase.from('members').select('id, first_name, last_name, email').in('id', ids) : { data: [] }
  const byId = new Map(((members ?? []) as any[]).map((m) => [m.id, m]))

  return {
    awards: ((data ?? []) as any[]).map((r) => {
      const m: any = byId.get(r.member_id)
      return { memberId: r.member_id, name: m ? `${m.first_name} ${m.last_name}`.trim() || m.email || 'Okänd' : 'Okänd', email: m?.email ?? null, source: r.source, awardedBy: r.awarded_by, note: r.note, awardedAt: r.awarded_at }
    })
  }
})
