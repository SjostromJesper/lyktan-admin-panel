// Portal 2.0 — medlemmar och event-XP: validering och hjälpfunktioner.

/** Standardvärden för event-XP. Speglar web/shared/utils/xpConfig.ts (XP_CONFIG.event); kan ändras per registrering. */
export const PORTAL2_EVENT_XP = { participation: 50, winner: 150 }

const text = (v: unknown, max: number) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max)

export const portal2Email = (v: unknown): string | null => {
  const e = String(v ?? '').trim().toLowerCase()
  if (!e) return null
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw createError({ statusCode: 400, statusMessage: 'Ogiltig e-postadress' })
  return e
}

export const portal2PhoneDigits = (v: unknown) => String(v ?? '').replace(/\D/g, '').replace(/^(00)?46/, '0')

export const portal2Phone = (v: unknown): string | null => {
  const p = String(v ?? '').trim()
  if (!p) return null
  const digits = portal2PhoneDigits(p)
  if (digits.length < 7 || digits.length > 15 || p.length > 30) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt telefonnummer' })
  return p
}

/** Namn, e-post och telefon för en medlem. Med `partial` returneras bara det som skickats. */
export const portal2ParseContact = (b: any, partial = false) => {
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in b
  if (has('firstName')) {
    const v = text(b.firstName, 60)
    if (!v) throw createError({ statusCode: 400, statusMessage: 'Förnamn saknas' })
    out.first_name = v
  }
  if (has('lastName')) {
    const v = text(b.lastName, 60)
    if (!v) throw createError({ statusCode: 400, statusMessage: 'Efternamn saknas' })
    out.last_name = v
  }
  if (has('email')) out.email = portal2Email(b.email)
  if (has('phone')) out.phone = portal2Phone(b.phone)
  return out
}

/**
 * Kontrollerar att e-post och telefon inte redan används av en annan medlem (telefon jämförs på siffrorna).
 * Kastar 409 och namnger vem som har dem, så att personalen kan slå ihop raderna i stället.
 */
export const portal2AssertContactFree = async (supabase: any, contact: { email?: string | null, phone?: string | null }, exceptId?: string) => {
  const { data, error } = await supabase.from('members').select('id, first_name, last_name, email, phone')
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })

  const phone = contact.phone ? portal2PhoneDigits(contact.phone) : ''
  for (const m of (data ?? []) as any[]) {
    if (m.id === exceptId) continue
    const name = `${m.first_name} ${m.last_name}`.trim() || m.email || 'en annan medlem'
    if (contact.email && m.email && String(m.email).toLowerCase() === contact.email) {
      throw createError({ statusCode: 409, statusMessage: `E-posten används redan av ${name}. Slå ihop raderna i stället.`, data: { memberId: m.id } })
    }
    if (phone && m.phone && portal2PhoneDigits(m.phone) === phone) {
      throw createError({ statusCode: 409, statusMessage: `Numret används redan av ${name}. Slå ihop raderna i stället.`, data: { memberId: m.id } })
    }
  }
}

/** Manuell XP-justering: positiv eller negativ, till kontots level (inget spel) eller ett spel. Anteckning krävs. */
export const portal2ParseXpAdjust = (b: any) => {
  const amount = Number(b?.amount)
  if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100000) throw createError({ statusCode: 400, statusMessage: 'Ange XP som ett heltal (inte 0)' })
  const note = text(b?.note, 140)
  if (note.length < 3) throw createError({ statusCode: 400, statusMessage: 'Skriv en kort anteckning om varför' })
  return { amount, note, skillId: text(b?.skillId, 40) || null }
}

export const portal2EventKey = (date: string, title: string) => {
  const slug = title.toLowerCase().replace(/[åä]/g, 'a').replace(/ö/g, 'o').replace(/é/g, 'e').normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return `${date}:${slug || 'event'}`
}

/** Registrering av ett event: vilka som deltog och vem som vann. XP per deltagare och vinnare kan justeras per event. */
export const portal2ParseEventXp = (b: any) => {
  const title = text(b?.title, 100)
  if (!title) throw createError({ statusCode: 400, statusMessage: 'Ange eventets namn' })

  const date = String(b?.date ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T12:00:00Z`).getTime())) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt datum' })

  const skillId = text(b?.skillId, 40)
  if (!skillId) throw createError({ statusCode: 400, statusMessage: 'Välj vilket spel eventet gäller' })

  const xp = (v: unknown, fallback: number, label: string) => {
    const n = v === '' || v == null ? fallback : Number(v)
    if (!Number.isInteger(n) || n < 0 || n > 10000) throw createError({ statusCode: 400, statusMessage: `Ogiltig XP för ${label}` })
    return n
  }
  const participationXp = xp(b?.participationXp, PORTAL2_EVENT_XP.participation, 'deltagande')
  const winnerXp = xp(b?.winnerXp, PORTAL2_EVENT_XP.winner, 'vinst')

  const raw = Array.isArray(b?.participants) ? b.participants : []
  if (!raw.length) throw createError({ statusCode: 400, statusMessage: 'Lägg till minst en deltagare' })
  if (raw.length > 300) throw createError({ statusCode: 400, statusMessage: 'Högst 300 deltagare per event' })

  const seen = new Set<string>()
  const participants = raw.flatMap((p: any) => {
    const memberId = String(p?.memberId ?? '')
    if (!/^[0-9a-f-]{36}$/i.test(memberId) || seen.has(memberId)) return []
    seen.add(memberId)
    return [{ memberId, winner: p?.winner === true }]
  })
  if (!participants.length) throw createError({ statusCode: 400, statusMessage: 'Lägg till minst en deltagare' })

  return { title, date, skillId, participationXp, winnerXp, participants, key: portal2EventKey(date, title) }
}
