// Tells the browser whether the signed-in account may open Portal 2.0. Worked out on every session read, so a
// ticked or cleared box applies without anyone having to log in again. The API checks it on its own.
export default defineNitroPlugin(() => {
  sessionHooks.hook('fetch', async (session) => {
    const user = session.user as { email?: string, portal2?: boolean } | undefined
    if (user) user.portal2 = await portal2Allowed(user.email)
  })
})
