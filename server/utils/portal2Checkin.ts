// Incheckning av bordsbokningar (migration 0061). Läsningarna tål att migrationen inte är körd,
// så att bokningssidorna och medlemsskanningen fungerar ändå.
import type { SupabaseClient } from '@supabase/supabase-js'

export type CheckinBooking = { id: string, start: string, end: string, table: string, partySize: number | null, checkedInAt: string | null }

/**
 * Medlemmens bekräftade bokningar idag, eller null om incheckningen inte är upplagd i databasen.
 * Räknar både bokningar kopplade till medlemmen och okopplade bokningar med medlemmens e-postadress
 * (gratiskonton och medlemmar som bokat utan koppling).
 */
export const portal2TodayBookings = async (supabase: SupabaseClient, member: { id: string, email?: string | null }): Promise<CheckinBooking[] | null> => {
  const today = () => supabase
    .from('bookings')
    .select('id, start_time, end_time, party_size, checked_in_at, tables ( name, public_name )')
    .eq('booking_date', getStockholmTodayIso())
    .eq('status', 'confirmed')

  const linked = await today().eq('member_id', member.id)
  if (linked.error) return null

  // Jokertecken i adressen ska tolkas bokstavligt (* går inte att skydda, så sådana adresser hoppas över).
  const email = String(member.email ?? '').trim()
  const byEmail = email && !email.includes('*')
    ? await today().is('member_id', null).ilike('customer_email', email.replace(/[\\%_]/g, '\\$&'))
    : { data: [], error: null }
  if (byEmail.error) return null

  const data = [...(linked.data ?? []), ...(byEmail.data ?? [])].sort((a: any, b: any) => String(a.start_time).localeCompare(String(b.start_time)))

  return ((data ?? []) as any[]).map((b) => {
    const table = String(b.tables?.public_name || b.tables?.name || '')
    return {
      id: b.id,
      start: String(b.start_time).slice(0, 5),
      end: String(b.end_time).slice(0, 5),
      table: /^\d+$/.test(table) ? `Bord ${table}` : table,
      partySize: b.party_size ?? null,
      checkedInAt: b.checked_in_at ?? null
    }
  })
}

/** Incheckningstid per boknings-id (tomt om inget är incheckat eller kolumnen saknas). */
export const portal2CheckinTimes = async (supabase: SupabaseClient, bookingIds: string[]): Promise<Map<string, string> | null> => {
  if (!bookingIds.length) return new Map()
  const { data, error } = await supabase.from('bookings').select('id, checked_in_at').in('id', bookingIds).not('checked_in_at', 'is', null)
  if (error) return null
  return new Map(((data ?? []) as any[]).map((b) => [b.id as string, b.checked_in_at as string]))
}
