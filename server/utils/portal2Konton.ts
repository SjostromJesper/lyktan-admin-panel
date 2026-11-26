// Portal 2.0 — konton: achievements, spel (skills) och belöningar. Validering och hjälpfunktioner.
import { randomBytes } from 'node:crypto'

export const ACH_KINDS = ['auto', 'manual', 'qr']
export const ACH_RULES = ['account', 'purchases', 'events', 'event_skills', 'wins', 'level', 'skill_level', 'membership_years', 'purchased']
export const ACH_FILTERS = ['product', 'collection', 'type', 'tag', 'title']
/** Regler som kräver ett tröskelvärde / ett spel. */
export const RULES_NEEDING_SKILL = ['skill_level']
export const RULES_WITHOUT_THRESHOLD = ['account']

const MISSING_TABLE = /achievements|achievement_codes|member_achievements|rewards|abbr|keywords|shop_items|purchase_lines|schema cache|does not exist/i
export const portal2KontonError = (message: string) =>
  createError({ statusCode: 500, statusMessage: MISSING_TABLE.test(message) ? 'Kör senaste migrationen (0055–0057) i Supabase först' : message })

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)
const intOrNull = (v: unknown) => (v === '' || v == null ? null : Number(v))
const dateOrNull = (v: unknown, label: string) => {
  if (v === '' || v == null) return null
  const d = new Date(String(v))
  if (Number.isNaN(d.getTime())) throw createError({ statusCode: 400, statusMessage: `Ogiltigt datum (${label})` })
  return d.toISOString()
}

/** Validerar en achievement från en request. Med `partial` returneras bara nycklarna som skickats. */
export const portal2ParseAchievement = (b: any, partial = false) => {
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in b

  if (has('name')) {
    const name = text(b.name, 80)
    if (!name) throw createError({ statusCode: 400, statusMessage: 'Namn saknas' })
    out.name = name
  }
  if (has('description')) out.description = text(b.description, 200)
  if (has('kind')) {
    if (!ACH_KINDS.includes(String(b.kind))) throw createError({ statusCode: 400, statusMessage: 'Ogiltig typ' })
    out.kind = b.kind
  }
  // Regeln hör ihop med typen: automatiska behöver en regel, övriga har ingen. Skicka alltid kind tillsammans med regelfälten.
  if (!partial || 'kind' in b || 'ruleType' in b) {
    const kind = String(b.kind ?? '')
    if (!ACH_KINDS.includes(kind)) throw createError({ statusCode: 400, statusMessage: 'Ogiltig typ' })
    const noFilter = { filter_type: null, filter_value: null, filter_label: null, rule_measure: 'units' }
    if (kind !== 'auto') {
      out.rule_type = null; out.rule_threshold = null; out.rule_skill_id = null
      Object.assign(out, noFilter)
    } else {
      const ruleType = String(b.ruleType ?? '')
      if (!ACH_RULES.includes(ruleType)) throw createError({ statusCode: 400, statusMessage: 'Välj en regel för den automatiska achievementen' })
      out.rule_type = ruleType
      const needsThreshold = !RULES_WITHOUT_THRESHOLD.includes(ruleType)
      const threshold = intOrNull(b.ruleThreshold)
      const maxThreshold = ruleType === 'purchased' ? 10_000_000 : 1000 // st eller kronor vid köp
      if (needsThreshold && (!Number.isInteger(threshold) || (threshold as number) < 1 || (threshold as number) > maxThreshold)) throw createError({ statusCode: 400, statusMessage: 'Ange ett antal (1 eller mer)' })
      out.rule_threshold = needsThreshold ? threshold : null
      const skill = text(b.ruleSkillId, 40) || null
      if (RULES_NEEDING_SKILL.includes(ruleType) && !skill) throw createError({ statusCode: 400, statusMessage: 'Välj vilket spel regeln gäller' })
      out.rule_skill_id = ['events', 'wins', 'skill_level'].includes(ruleType) ? skill : null

      if (ruleType === 'purchased') {
        // "Köp X st (eller för X kr) av en produkt eller kategori."
        const filterType = String(b.filterType ?? '')
        const filterValue = text(b.filterValue, 80)
        if (!ACH_FILTERS.includes(filterType)) throw createError({ statusCode: 400, statusMessage: 'Välj vad som ska räknas (produkt eller kategori)' })
        if (!filterValue) throw createError({ statusCode: 400, statusMessage: 'Välj vilken produkt eller kategori som ska räknas' })
        Object.assign(out, { filter_type: filterType, filter_value: filterValue, filter_label: text(b.filterLabel, 120) || filterValue, rule_measure: b.ruleMeasure === 'kr' ? 'kr' : 'units' })
      } else {
        Object.assign(out, noFilter)
      }
    }
  }
  if (has('rewardXp')) {
    const xp = Number(b.rewardXp ?? 0)
    if (!Number.isInteger(xp) || xp < 0 || xp > 100000) throw createError({ statusCode: 400, statusMessage: 'Ogiltig belöning (XP)' })
    out.reward_xp = xp
  }
  if (has('rewardSkillId')) out.reward_skill_id = text(b.rewardSkillId, 40) || null
  if (has('hidden')) out.hidden = b.hidden === true
  if (has('active')) out.active = b.active !== false
  if (has('availableFrom')) out.available_from = dateOrNull(b.availableFrom, 'från')
  if (has('availableUntil')) out.available_until = dateOrNull(b.availableUntil, 'till')
  if (out.available_from && out.available_until && String(out.available_until) < String(out.available_from)) {
    throw createError({ statusCode: 400, statusMessage: 'Slutdatum kan inte vara före startdatum' })
  }
  if (has('maxAwards')) {
    const m = intOrNull(b.maxAwards)
    if (m !== null && (!Number.isInteger(m) || m < 1)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt maxantal' })
    out.max_awards = m
  }
  return out
}

export const portal2ParseCode = (b: any, partial = false) => {
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in b
  if (has('label')) out.label = text(b.label, 80)
  if (has('validFrom')) out.valid_from = dateOrNull(b.validFrom, 'från')
  if (has('validUntil')) out.valid_until = dateOrNull(b.validUntil, 'till')
  if (out.valid_from && out.valid_until && String(out.valid_until) < String(out.valid_from)) throw createError({ statusCode: 400, statusMessage: 'Slutdatum kan inte vara före startdatum' })
  if (has('maxUses')) {
    const m = intOrNull(b.maxUses)
    if (m !== null && (!Number.isInteger(m) || m < 1)) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt maxantal' })
    out.max_uses = m
  }
  if ('active' in b) out.active = b.active !== false
  return out
}

const CODE_ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789' // utan tecken som liknar varandra (l, 1, O, 0)

/** Slumpad kod som är svår att gissa: 12 tecken ur ett alfabet på 54 tecken. */
export const portal2RandomCode = (length = 12) => {
  const bytes = randomBytes(length)
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')
}

// --- Spel (skills) --------------------------------------------------------------------------------
export const PALETTE: [string, string][] = [
  ['#FDE3D6', '#9A2F00'], ['#FFF1C2', '#7A5A00'], ['#E8DDFB', '#5B2DB0'], ['#FBDADF', '#9B1C31'],
  ['#DDEFF2', '#185E6B'], ['#DCE6FB', '#1E4FB8'], ['#D6F0DF', '#1D5E36'], ['#EADCF7', '#6A2FA8'],
  ['#FFE0F0', '#9B1B63'], ['#E4F0C8', '#4B5F12']
]

const HEX = /^#[0-9a-fA-F]{6}$/

export const portal2SkillSlug = (name: string) =>
  name.toLowerCase().replace(/[åä]/g, 'a').replace(/ö/g, 'o').replace(/é/g, 'e').normalize('NFD').replace(/[^a-z0-9]+/g, '').slice(0, 24)

export const portal2ParseSkill = (b: any, partial = false) => {
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in b
  if (has('name')) {
    const name = text(b.name, 40)
    if (!name) throw createError({ statusCode: 400, statusMessage: 'Namn saknas' })
    out.name = name
  }
  if (has('abbr')) out.abbr = text(b.abbr, 4).toUpperCase()
  for (const [key, col] of [['bg', 'bg'], ['fg', 'fg']] as const) {
    if (has(key)) {
      if (!HEX.test(String(b[key] ?? ''))) throw createError({ statusCode: 400, statusMessage: 'Ogiltig färg' })
      out[col] = String(b[key]).toUpperCase()
    }
  }
  if (has('keywords')) {
    const list = (Array.isArray(b.keywords) ? b.keywords : String(b.keywords ?? '').split(',')).map((k: unknown) => text(k, 60).toLowerCase()).filter(Boolean)
    out.keywords = [...new Set(list)].slice(0, 20)
  }
  if (has('active')) out.active = b.active !== false
  if (has('sort')) out.sort = Number.isInteger(Number(b.sort)) ? Number(b.sort) : 100
  return out
}

export const portal2ParseReward = (b: any, partial = false) => {
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in b
  if (has('name')) {
    const name = text(b.name, 80)
    if (!name) throw createError({ statusCode: 400, statusMessage: 'Namn saknas' })
    out.name = name
  }
  if (has('description')) out.description = text(b.description, 200)
  if (has('skillId')) out.skill_id = text(b.skillId, 40) || null
  if (has('minLevel')) {
    const lvl = Number(b.minLevel)
    if (!Number.isInteger(lvl) || lvl < 1 || lvl > 50) throw createError({ statusCode: 400, statusMessage: 'Level måste vara mellan 1 och 50' })
    out.min_level = lvl
  }
  if (has('shopifyProductId')) out.shopify_product_id = text(b.shopifyProductId, 40) || null
  if (has('shopifyProductTitle')) out.shopify_product_title = text(b.shopifyProductTitle, 120) || null
  if (has('active')) out.active = b.active !== false
  return out
}

/** Skriver belöns-XP för en utdelad achievement (en gång per medlem tack vare det unika indexet). */
export const portal2GrantReward = async (supabase: any, memberId: string, ach: any, by: string) => {
  if (!(ach.reward_xp > 0)) return
  const { error } = await supabase.from('xp_events').insert({
    member_id: memberId, skill_id: ach.reward_skill_id, source: 'achievement', xp: ach.reward_xp,
    event_ref: `achievement:${ach.id}`, note: `Achievement · ${ach.name}`, created_by: by
  })
  if (error && (error as any).code !== '23505') throw createError({ statusCode: 500, statusMessage: error.message })
}

/** Tar bort belöns-XP för en achievement (för en medlem, eller för alla om memberId saknas). */
export const portal2RemoveReward = async (supabase: any, achievementId: string, memberId?: string) => {
  let q = supabase.from('xp_events').delete().eq('source', 'achievement').eq('event_ref', `achievement:${achievementId}`)
  if (memberId) q = q.eq('member_id', memberId)
  await q
}

// --- Kassaköp (butiksköp som personalen registrerar för hand) ----------------------------------------
const lowerTags = (v: unknown) => [...new Set((Array.isArray(v) ? v : String(v ?? '').split(',')).map((t: unknown) => text(t, 40).toLowerCase()).filter(Boolean))].slice(0, 10)

/** Validerar raderna i ett registrerat butiksköp. Beloppet är summan för raden (inte styckpris). */
export const portal2ParseKassaLines = (raw: unknown) => {
  if (!Array.isArray(raw) || !raw.length) throw createError({ statusCode: 400, statusMessage: 'Lägg till minst en rad' })
  if (raw.length > 30) throw createError({ statusCode: 400, statusMessage: 'Högst 30 rader per köp' })

  return raw.map((l: any, i) => {
    // En Shopify-produkt anges med sitt id; namnet hämtas då från Shopify när köpet registreras.
    const productId = l?.productId == null || l.productId === '' ? null : String(l.productId)
    if (productId !== null && !/^\d{1,20}$/.test(productId)) throw createError({ statusCode: 400, statusMessage: `Rad ${i + 1}: ogiltig produkt` })
    const title = text(l?.title, 120)
    if (!title && productId === null) throw createError({ statusCode: 400, statusMessage: `Rad ${i + 1}: ange vad som köptes` })
    const quantity = Number(l?.quantity)
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) throw createError({ statusCode: 400, statusMessage: `Rad ${i + 1}: antal måste vara ett heltal mellan 1 och 10 000` })
    const amountKr = Number(String(l?.amountKr ?? '').replace(',', '.'))
    if (!Number.isFinite(amountKr) || amountKr < 0 || amountKr > 1_000_000) throw createError({ statusCode: 400, statusMessage: `Rad ${i + 1}: ange summan i kronor` })
    return { title, productId, quantity, amountCents: Math.round(amountKr * 100), tags: lowerTags(l?.tags) }
  })
}

/** XP för en rad: 1 XP per hel krona. */
export const portal2KassaXp = (amountCents: number) => Math.floor(amountCents / 100)

export const portal2ParseShopItem = (b: any, partial = false) => {
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in b
  if (has('name')) {
    const name = text(b.name, 80)
    if (!name) throw createError({ statusCode: 400, statusMessage: 'Namn saknas' })
    out.name = name
  }
  if (has('priceKr')) {
    if (b.priceKr === '' || b.priceKr == null) out.price_kr = null
    else {
      const p = Number(String(b.priceKr).replace(',', '.'))
      if (!Number.isFinite(p) || p < 0 || p > 100000) throw createError({ statusCode: 400, statusMessage: 'Ogiltigt pris' })
      out.price_kr = Math.round(p * 100) / 100
    }
  }
  if (has('tags')) out.tags = lowerTags(b.tags)
  if ('active' in b) out.active = b.active !== false
  return out
}
