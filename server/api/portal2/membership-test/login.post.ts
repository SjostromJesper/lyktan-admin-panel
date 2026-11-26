// MEMBERSHIP TEST — "Logga in mot Yabie": one login attempt over plain HTTP (no retries, nothing bypassed).
import { yabieRequireSuperAdmin } from '../../../utils/yabie/guard'
import { yabieLogin, YabieAuthError } from '../../../utils/yabie/auth'

export default defineEventHandler(async (event) => {
  await yabieRequireSuperAdmin(event)

  try {
    await yabieLogin({ manual: true })
  } catch (err: any) {
    if (err instanceof YabieAuthError) throw createError({ statusCode: err.code === 'no-credentials' || err.code === 'migration' ? 409 : 422, statusMessage: err.message })
    throw createError({ statusCode: 500, statusMessage: 'Inloggningen misslyckades oväntat.' })
  }

  return { ok: true }
})
