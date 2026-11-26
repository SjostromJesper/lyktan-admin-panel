// MEMBERSHIP TEST — forget the stored Yabie tokens.
import { yabieRequireSuperAdmin } from '../../../utils/yabie/guard'
import { yabieClearTokens } from '../../../utils/yabie/store'

export default defineEventHandler(async (event) => {
  await yabieRequireSuperAdmin(event)
  await yabieClearTokens()
  return { ok: true }
})
