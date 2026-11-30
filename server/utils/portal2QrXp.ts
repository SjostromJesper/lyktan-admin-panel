// Portal 2.0 — QR-koder för XP (migration 0061). Kunden hämtar XP på butiklyktan.se
// (web/server/utils/xpCodes.ts); varje hämtning är en rad i xp_events med event_ref 'qr:<kodens id>'.
import type { SupabaseClient } from '@supabase/supabase-js'

export const portal2QrXpError = (message: string) =>
  createError({ statusCode: 500, statusMessage: /xp_codes|schema cache|does not exist/i.test(message) ? 'Kör migration 0061 i Supabase först' : message })

export const portal2QrCode = (r: any, claimed: number) => ({
  id: r.id as string,
  code: r.code as string,
  title: r.title as string,
  skillId: r.skill_id as string,
  xp: r.xp as number,
  active: r.active as boolean,
  createdBy: (r.created_by ?? null) as string | null,
  createdAt: r.created_at as string,
  expiresAt: r.expires_at as string,
  claimed
})

/** Hämtningar per kod. */
export const portal2QrClaims = async (supabase: SupabaseClient, codeIds: string[]) => {
  const claims = new Map<string, { memberId: string, at: string }[]>()
  if (!codeIds.length) return claims

  const { data, error } = await supabase.from('xp_events').select('member_id, event_ref, created_at').eq('source', 'event').in('event_ref', codeIds.map((id) => `qr:${id}`)).order('created_at').limit(5000)
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })

  for (const r of (data ?? []) as any[]) {
    const id = String(r.event_ref).slice(3)
    claims.set(id, [...(claims.get(id) ?? []), { memberId: r.member_id, at: r.created_at }])
  }
  return claims
}
