// Portal 2.0 — create the concrete ticket events for the coming weeks (within each rule's publish
// window). Safe to run repeatedly: occurrences that already exist are skipped. Callable by staff
// with events edit access, or by a scheduler sending the header `x-cron-secret` (env CRON_SECRET).
export default defineEventHandler(async (event) => {
  const secret = process.env.CRON_SECRET
  const fromCron = Boolean(secret) && getHeader(event, 'x-cron-secret') === secret
  if (!fromCron) await requireAccess(event, 'events', 'edit')

  return portal2GenerateOccurrences()
})
