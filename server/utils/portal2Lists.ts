// Portal 2.0 — lists with per-list settings (pre-orders, league sign-ups, waitlists, …).
export const PORTAL2_LIST_KINDS = ['preorder', 'signup', 'waitlist', 'custom']
export const PORTAL2_LIST_STATUSES = ['open', 'closed', 'done']

export type ListField = { key: string, label: string, type: 'text' | 'select' | 'checkbox', options?: string[], required?: boolean }

const DATE = /^\d{4}-\d{2}-\d{2}$/
const intOrNull = (v: unknown) => (v === '' || v == null ? null : Number(v))

const parseFields = (raw: unknown): ListField[] => {
  if (!Array.isArray(raw)) throw createError({ statusCode: 400, statusMessage: 'Ogiltiga frågor' })
  if (raw.length > 8) throw createError({ statusCode: 400, statusMessage: 'Högst 8 egna frågor' })

  return raw.map((f: any, i) => {
    const label = String(f?.label ?? '').trim().slice(0, 60)
    const type = ['text', 'select', 'checkbox'].includes(f?.type) ? f.type : 'text'
    if (!label) throw createError({ statusCode: 400, statusMessage: 'Alla frågor behöver en text' })
    const options = type === 'select' ? (Array.isArray(f.options) ? f.options : String(f.options ?? '').split(',')).map((o: unknown) => String(o).trim()).filter(Boolean).slice(0, 20) : undefined
    if (type === 'select' && !options?.length) throw createError({ statusCode: 400, statusMessage: `Frågan "${label}" behöver alternativ` })
    return { key: String(f?.key || `f${i + 1}`).replace(/[^a-z0-9_]/gi, '').slice(0, 20) || `f${i + 1}`, label, type, ...(options ? { options } : {}), required: Boolean(f?.required) }
  })
}

/** Validates list settings from a request body. With `partial`, only the keys present are returned. */
export const portal2ParseListSettings = (b: any, partial = false) => {
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in b

  if (has('name')) {
    const name = String(b.name ?? '').trim().slice(0, 120)
    if (!name) throw createError({ statusCode: 400, statusMessage: 'Namn saknas' })
    out.name = name
  }
  if (has('kind')) {
    const kind = String(b.kind ?? 'custom')
    if (!PORTAL2_LIST_KINDS.includes(kind)) throw createError({ statusCode: 400, statusMessage: 'Ogiltig listtyp' })
    out.kind = kind
  }
  if (has('description')) out.description = String(b.description ?? '').trim().slice(0, 400) || null
  for (const [key, col] of [['eventDate', 'event_date'], ['opensAt', 'opens_at'], ['closesAt', 'closes_at']] as const) {
    if (has(key)) {
      const v = b[key] ? String(b[key]) : null
      if (v && !DATE.test(v)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt datum' })
      out[col] = v
    }
  }
  for (const [key, col] of [['usesPayment', 'uses_payment'], ['waitlistWhenFull', 'waitlist_when_full'], ['requirePhone', 'require_phone'], ['requireEmail', 'require_email']] as const) {
    if (has(key)) out[col] = Boolean(b[key])
  }
  if (has('priceKr')) {
    const v = intOrNull(b.priceKr)
    if (v !== null && (!Number.isInteger(v) || v < 0)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt pris' })
    out.price_kr = v
  }
  if (has('depositKr')) {
    const v = intOrNull(b.depositKr) ?? 0
    if (!Number.isInteger(v) || v < 0) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt förskott' })
    out.deposit_kr = v
  }
  if (has('maxPerPerson')) {
    const v = intOrNull(b.maxPerPerson) ?? 1
    if (!Number.isInteger(v) || v < 1 || v > 50) throw createError({ statusCode: 400, statusMessage: 'Max per person ska vara 1–50' })
    out.max_per_person = v
  }
  if (has('totalCap')) {
    const v = intOrNull(b.totalCap)
    if (v !== null && (!Number.isInteger(v) || v < 1)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt totalt antal' })
    out.total_cap = v
  }
  if (has('completionLabel')) out.completion_label = String(b.completionLabel ?? '').trim().slice(0, 30) || 'Klar'
  if (has('fields')) out.fields = parseFields(b.fields ?? [])
  if ('status' in b) {
    if (!PORTAL2_LIST_STATUSES.includes(String(b.status))) throw createError({ statusCode: 400, statusMessage: 'Ogiltig status' })
    out.status = b.status
  }

  const price = out.price_kr as number | null | undefined
  const deposit = out.deposit_kr as number | undefined
  if (price != null && deposit != null && deposit > price) throw createError({ statusCode: 400, statusMessage: 'Förskottet kan inte vara större än priset' })
  const opens = out.opens_at as string | null | undefined
  const closes = out.closes_at as string | null | undefined
  if (opens && closes && closes < opens) throw createError({ statusCode: 400, statusMessage: 'Stängningsdatum kan inte vara före öppningsdatum' })

  return out
}

export const portal2NormPhone = (v: string) => v.replace(/[^\d+]/g, '').replace(/^00/, '+')
