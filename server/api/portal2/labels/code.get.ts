// Portal 2.0 — a random EAN-8 for a new label that no card has been given before.
import { randomEan } from '#shared/utils/ean'

export default defineEventHandler(async (event) => {
  await requireAccess(event, 'scan', 'view')

  const supabase = useSupabaseAdmin()

  for (let attempt = 0; attempt < 10; attempt++) {
    const code = randomEan()
    const used = await supabase.from('scan_items').select('id').eq('label_code', code).limit(1)
    if (used.error) throw createError({ statusCode: 500, statusMessage: used.error.message })
    if (!used.data?.length) return { code }
  }

  throw createError({ statusCode: 500, statusMessage: 'Hittade ingen ledig kod' })
})
