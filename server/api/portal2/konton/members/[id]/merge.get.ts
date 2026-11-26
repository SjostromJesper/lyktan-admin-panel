// Portal 2.0 — förhandsvisning av en sammanslagning: vad som flyttas från källan till målet ([id]).
export default defineEventHandler(async (event) => {
  await requireAccess(event, 'members', 'view')
  const targetId = getRouterParam(event, 'id')!
  const sourceId = String(getQuery(event).sourceId ?? '')
  const supabase = useSupabaseAdmin()

  if (!/^[0-9a-f-]{36}$/i.test(sourceId) || sourceId === targetId) throw createError({ statusCode: 400, statusMessage: 'Välj en annan medlem att slå ihop med' })

  const load = async (id: string) => {
    const { data: m } = await supabase.from('members').select('id, first_name, last_name, email, phone, tier, expiry_date, auth_user_id').eq('id', id).maybeSingle()
    if (!m) throw createError({ statusCode: 404, statusMessage: 'Medlemmen finns inte' })
    const count = async (table: string) => (await supabase.from(table).select('id', { count: 'exact', head: true }).eq('member_id', id)).count ?? 0
    const [xp, ach, purchases, bookings, renewals] = await Promise.all([count('xp_events'), count('member_achievements'), count('purchase_lines'), count('bookings'), count('membership_renewals')])
    return {
      id: m.id, name: `${m.first_name} ${m.last_name}`.trim() || m.email || 'Namnlös', email: m.email, phone: m.phone, tier: m.tier, expiryDate: m.expiry_date, linked: Boolean((m as any).auth_user_id),
      counts: { xp, achievements: ach, purchases, bookings, renewals }
    }
  }

  const [source, target] = await Promise.all([load(sourceId), load(targetId)])
  return { source, target, blocked: source.linked && target.linked ? 'Båda har en inloggning och kan inte slås ihop.' : null }
})
