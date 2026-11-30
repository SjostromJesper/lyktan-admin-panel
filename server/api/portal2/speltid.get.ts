// Portal 2.0 — speltid: incheckade bordsbokningar. Speltiden är bokningens längd.
const minutes = (from: string, to: string) => {
  const [a, b] = [from, to].map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)))
  return Math.max(0, b! - a!)
}

export default defineEventHandler(async (event) => {
  await requireAccess(event, 'bookings', 'view')

  const days = [30, 90, 365].find((d) => d === Number(getQuery(event).days)) ?? 30
  const today = getStockholmTodayIso()
  const since = new Date(Date.parse(`${today}T12:00:00Z`) - (days - 1) * 86400000).toISOString().slice(0, 10)

  const { data, error } = await useSupabaseAdmin()
    .from('bookings')
    .select('id, member_id, booking_date, start_time, end_time, checked_in_at, checked_in_by, members ( first_name, last_name ), tables ( name, public_name )')
    .not('checked_in_at', 'is', null)
    .eq('status', 'confirmed')
    .gte('booking_date', since)
    .order('booking_date', { ascending: false })
    .order('start_time', { ascending: false })
    .limit(2000)

  if (error) {
    throw createError({ statusCode: 500, statusMessage: /checked_in/.test(error.message) ? 'Kör migration 0061 i Supabase först' : error.message })
  }

  const visits = ((data ?? []) as any[]).map((b) => {
    const table = String(b.tables?.public_name || b.tables?.name || '')
    return {
      id: b.id as string,
      memberId: (b.member_id ?? null) as string | null,
      name: b.members ? `${b.members.first_name} ${b.members.last_name}`.trim() || '(namnlös)' : '(borttagen medlem)',
      date: b.booking_date as string,
      start: String(b.start_time).slice(0, 5),
      end: String(b.end_time).slice(0, 5),
      table: /^\d+$/.test(table) ? `Bord ${table}` : table,
      minutes: minutes(String(b.start_time), String(b.end_time)),
      checkedInAt: b.checked_in_at as string,
      checkedInBy: (b.checked_in_by ?? null) as string | null
    }
  })

  const perMember = new Map<string, { name: string, visits: number, minutes: number, last: string }>()
  for (const v of visits) {
    const key = v.memberId ?? v.id
    // Newest first, so the first row seen holds the latest visit.
    const m = perMember.get(key) ?? { name: v.name, visits: 0, minutes: 0, last: v.date }
    m.visits++
    m.minutes += v.minutes
    perMember.set(key, m)
  }

  return {
    days,
    totals: { visits: visits.length, minutes: visits.reduce((sum, v) => sum + v.minutes, 0), members: perMember.size },
    members: [...perMember.entries()].map(([id, m]) => ({ id, ...m })).sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, 'sv')),
    visits: visits.slice(0, 200)
  }
})
