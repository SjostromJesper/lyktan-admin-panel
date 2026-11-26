// Portal 2.0 is for the owner's account only. This covers every /api/portal2 route in one place, on top of the
// routes' own section checks; the pages are redirected by app/middleware/auth.global.ts.
export default defineEventHandler(async (event) => {
  let path = event.path.split('?')[0]!
  try {
    path = decodeURIComponent(path)
  } catch { /* keep the raw path */ }

  if (!/^\/+api\/+portal2(\/|$)/i.test(path)) return

  const user = await requireAdminSession(event)

  if (user.email !== SUPER_ADMIN_EMAIL) {
    throw createError({ statusCode: 403, statusMessage: 'Portal 2.0 är inte öppen för ditt konto' })
  }
})
