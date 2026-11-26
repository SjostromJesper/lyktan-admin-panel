// Portal 2.0 — set the shelf (colour + shelf plan) a batch is stored on.
const COLORS = ['Orange', 'Blå', 'Grön', 'Lila', 'Gul']

export default defineEventHandler(async (event) => {
  await requireAccess(event, 'scan', 'edit')

  const id = getRouterParam(event, 'id')
  const body = (await readBody(event)) ?? {}

  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Id saknas' })

  const patch: Record<string, unknown> = {}

  if ('shelf_color' in body) {
    if (body.shelf_color !== null && !COLORS.includes(body.shelf_color)) throw createError({ statusCode: 400, statusMessage: 'Ogiltig hyllfärg' })
    patch.shelf_color = body.shelf_color
  }

  if ('shelf_plan' in body) {
    const plan = body.shelf_plan === null ? null : Number(body.shelf_plan)
    if (plan !== null && (!Number.isInteger(plan) || plan < 1 || plan > 9)) throw createError({ statusCode: 400, statusMessage: 'Hyllplan ska vara 1–9' })
    patch.shelf_plan = plan
  }

  if (!Object.keys(patch).length) throw createError({ statusCode: 400, statusMessage: 'Inget att uppdatera' })

  const { error } = await useSupabaseAdmin().from('scan_batches').update(patch).eq('id', id)
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })

  return { ok: true }
})
