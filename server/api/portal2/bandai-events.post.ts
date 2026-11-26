// Portal 2.0 — save pasted Bandai TCG+ JSON. Replaces the saved events with what was pasted
// (paste all shops at once). Needs migration 0048.
export default defineEventHandler(async (event) => {
  const user = await requireAccess(event, 'events', 'edit')

  const raw = String(((await readBody(event)) ?? {}).raw ?? '')
  if (!raw.trim()) throw createError({ statusCode: 400, statusMessage: 'Klistra in texten från länkarna först' })
  if (raw.length > 2_000_000) throw createError({ statusCode: 413, statusMessage: 'Texten är för stor' })

  const { events, seen } = portal2ParseBandaiPaste(raw)
  if (!seen) throw createError({ statusCode: 400, statusMessage: 'Hittade inga event i texten. Klistra in hela svaret från länkarna (börjar med {"success":…).' })
  if (!events.length) throw createError({ statusCode: 400, statusMessage: 'Hittade event, men inga från våra fem butiker.' })

  const { error } = await useSupabaseAdmin().from('portal2_snapshots').upsert(
    { key: 'bandai_events', data: { events }, updated_by: user.email, updated_at: new Date().toISOString() },
    { onConflict: 'key' }
  )
  if (error) throw createError({ statusCode: 500, statusMessage: /portal2_snapshots/.test(error.message) ? 'Kör migration 0048 i Supabase först' : error.message })

  return { saved: events.length, shops: [...new Set(events.map((e) => e.shop))] }
})
