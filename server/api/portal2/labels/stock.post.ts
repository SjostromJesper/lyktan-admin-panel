// Portal 2.0 — "Lägg upp i webbshoppen" from the label page. Creates one scan item per physical copy (the same
// stock model as scanned singles) with the photo; the page then publishes them one at a time through
// /api/scan/batches/:id/publish, which is idempotent and keeps each request short.
import { randomUUID } from 'node:crypto'
import { normalizeEan } from '#shared/utils/ean'
import { SCAN_CONDITIONS, SCAN_GAMES } from '../../../utils/scanItems'

const BUCKET = 'scan-images'
const LANGUAGES = ['en', 'ja', 'sv', 'de', 'fr', 'it', 'es', 'pt', 'ko', 'zhs', 'zht']
const MAX_IMAGE_BYTES = 4 * 1024 * 1024

const text = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const bad = (statusMessage: string) => createError({ statusCode: 400, statusMessage })

export default defineEventHandler(async (event) => {
  const admin = await requireAccess(event, 'scan', 'edit')
  const body = (await readBody(event)) ?? {}

  const name = text(body.name, 120)
  const setCode = text(body.setCode, 20).toUpperCase()
  const number = text(body.number, 20)
  const priceSek = Number(body.priceSek)
  const quantity = Number(body.quantity)

  if (!name) throw bad('Kortnamn saknas')
  // Without a number, copies of the same card could not be told apart from other cards with the same name.
  if (!number) throw bad('Kortnummer saknas')
  if (!SCAN_GAMES.includes(body.game)) throw bad('Välj spel')
  if (!SCAN_CONDITIONS.includes(body.condition)) throw bad('Välj skick')
  if (!LANGUAGES.includes(body.language)) throw bad('Välj språk')
  if (!Number.isInteger(priceSek) || priceSek < 1 || priceSek > 1_000_000) throw bad('Priset i webbshoppen måste vara hela kronor')
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw bad('Antal måste vara 1–99')

  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image ?? ''))
  if (!match) throw bad('Bild saknas')
  const image = Buffer.from(match[1]!, 'base64')
  if (image.length > MAX_IMAGE_BYTES || image[0] !== 0xff || image[1] !== 0xd8) throw bad('Bilden är för stor eller inte en JPEG')

  const labelCode = normalizeEan(body.labelCode)
  if (!labelCode) throw bad('Streckkoden måste vara en giltig EAN-8')

  const supabase = useSupabaseAdmin()
  const fail = (message: string) =>
    createError({
      statusCode: 500,
      statusMessage: /sort_tag|label_code|scan_items_game_check/.test(message) ? 'Kör migration 0060_label_singles.sql i Supabase först' : message
    })

  // Fails early (before anything is created) if the migration hasn't been run.
  const probe = await supabase.from('scan_items').select('sort_tag, label_code').limit(1)
  if (probe.error) throw fail(probe.error.message)

  // A barcode must mean one card: the same code may only be reused for more copies of that card.
  const sameCode = await supabase.from('scan_items').select('manual_name, manual_collector_number').eq('label_code', labelCode)
  if (sameCode.error) throw fail(sameCode.error.message)
  const other = sameCode.data?.find((i) => i.manual_name !== name || i.manual_collector_number !== number)
  if (other) throw createError({ statusCode: 409, statusMessage: `Streckkoden används redan av ${other.manual_name}. Slumpa en ny och skriv ut etiketten igen.` })

  // One batch per day collects the cards added from the label page.
  const batchName = `Etiketter ${new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date())}`
  const existing = await supabase.from('scan_batches').select('id').eq('name', batchName).order('created_at').limit(1)
  if (existing.error) throw fail(existing.error.message)

  let batchId: string | undefined = existing.data?.[0]?.id
  if (!batchId) {
    const created = await supabase.from('scan_batches').insert({ name: batchName, status: 'confirmed', created_by: admin.email }).select('id').single()
    if (created.error || !created.data) throw fail(created.error?.message ?? 'Kunde inte skapa bunten')
    batchId = created.data.id
  }

  const last = await supabase.from('scan_items').select('position').eq('batch_id', batchId).order('position', { ascending: false }).limit(1)
  if (last.error) throw fail(last.error.message)
  const start = last.data?.[0]?.position ?? 0

  const path = `${batchId}/label-${randomUUID()}.jpg`
  const upload = await supabase.storage.from(BUCKET).upload(path, image, { contentType: 'image/jpeg' })
  if (upload.error) throw fail(`Bilden kunde inte sparas: ${upload.error.message}`)

  const rows = Array.from({ length: quantity }, (_, i) => ({
    batch_id: batchId,
    position: start + i + 1,
    filename: `etikett-${labelCode}.jpg`,
    image_path: path,
    image_source: 'scan',
    game: body.game,
    status: 'confirmed',
    condition: body.condition,
    language: body.language,
    is_foil: body.foil === true,
    is_manual: true,
    manual_name: name,
    manual_set_code: setCode || null,
    manual_set_name: text(body.setName, 120) || setCode || null,
    manual_collector_number: number,
    manual_rarity: text(body.rarity, 40) || null,
    price_sek: priceSek,
    price_overridden: true,
    sales_channel: 'shopify',
    sort_tag: text(body.sortTag, 40) || null,
    label_code: labelCode
  }))

  const inserted = await supabase.from('scan_items').insert(rows).select('id, position')
  if (inserted.error || !inserted.data) {
    await supabase.storage.from(BUCKET).remove([path])
    throw fail(inserted.error?.message ?? 'Kunde inte spara korten')
  }

  return { batchId: batchId!, ids: [...inserted.data].sort((a, b) => a.position - b.position).map((r) => r.id as string) }
})
