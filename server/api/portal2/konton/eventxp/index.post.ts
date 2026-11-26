// Portal 2.0 — registrera ett event: deltagande ger XP i spelets skill, vinnaren får bonus-XP.
// Säkert att köra igen för samma event och datum: den som redan fått XP hoppas över.
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'members', 'edit')
  const p = portal2ParseEventXp(await readBody(event))
  const supabase = useSupabaseAdmin()

  const { data: skill } = await supabase.from('skills').select('id, active').eq('id', p.skillId).maybeSingle()
  if (!skill) throw createError({ statusCode: 400, statusMessage: 'Spelet finns inte' })

  const { data: found } = await supabase.from('members').select('id').in('id', p.participants.map((x) => x.memberId))
  const known = new Set(((found ?? []) as any[]).map((m) => m.id as string))
  const participants = p.participants.filter((x) => known.has(x.memberId))
  if (!participants.length) throw createError({ statusCode: 404, statusMessage: 'Medlemmarna finns inte' })

  // Dagens datum använder nuet; äldre datum läggs mitt på dagen så att historiken hamnar rätt.
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date())
  const createdAt = p.date === today ? new Date().toISOString() : new Date(`${p.date}T12:00:00Z`).toISOString()

  // Redan registrerade rader hoppas över (databasens unika index är ett andra lås mot samtidiga registreringar).
  const { data: existing } = await supabase.from('xp_events').select('member_id, event_ref').in('event_ref', [`attend:${p.key}`, `placement:${p.key}`]).in('member_id', participants.map((x) => x.memberId))
  const have = new Set(((existing ?? []) as any[]).map((r) => `${r.member_id}|${r.event_ref}`))

  const insertOne = async (row: Record<string, unknown>) => {
    if (have.has(`${row.member_id}|${row.event_ref}`)) return false
    const { error } = await supabase.from('xp_events').insert(row)
    if (!error) return true
    if ((error as any).code === '23505') return false
    throw createError({ statusCode: 500, statusMessage: error.message })
  }

  let added = 0, winnersAdded = 0, already = 0
  for (const x of participants) {
    if (p.participationXp > 0) {
      const ok = await insertOne({ member_id: x.memberId, skill_id: p.skillId, source: 'event', xp: p.participationXp, event_ref: `attend:${p.key}`, note: p.title, created_by: user.email, created_at: createdAt })
      if (ok) added++; else already++
    }
    if (x.winner && p.winnerXp > 0) {
      if (await insertOne({ member_id: x.memberId, skill_id: p.skillId, source: 'bonus', xp: p.winnerXp, event_ref: `placement:${p.key}`, note: `Vinnare · ${p.title}`, created_by: user.email, created_at: createdAt })) winnersAdded++
    }
  }

  setResponseStatus(event, 201)
  return { key: p.key, added, winnersAdded, alreadyRegistered: already, unknownMembers: p.participants.length - participants.length }
})
