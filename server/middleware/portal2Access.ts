// Portal 2.0 is only for the accounts in server/utils/portal2Access.ts. This covers every /api/portal2 route in one place, on top of the
// routes' own section checks; the pages are redirected by app/middleware/auth.global.ts.
export default defineEventHandler(async (event) => {
  let path = event.path.split('?')[0]!
  try {
    path = decodeURIComponent(path)
  } catch { /* keep the raw path */ }

  if (!/^\/+api\/+portal2(\/|$)/i.test(path)) return

  const user = await requireAdminSession(event)

  if (!await portal2Allowed(user.email)) {
    throw createError({ statusCode: 403, statusMessage: 'Portal 2.0 är inte öppen för ditt konto' })
  }
})
