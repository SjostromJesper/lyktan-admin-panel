// Portal 2.0 — upcoming own events plus publisher events that aren't created yet.
import publisher from '../../../data/publisherEvents.json'

export default defineEventHandler(async (event) => {
  await requireAccess(event, 'events', 'view')

  const events = await portal2UpcomingEvents()
  const today = getStockholmTodayIso()

  // Publisher events (snapshot of the weekly overview) that haven't ended.
  // Phase 2 stores the publisher id on our own event, so created ones drop out.
  const suggestions = ((publisher as any).rows as any[])
    .filter((r) => !r.slut || r.slut >= today)
    .filter((r) => r.start)
    .sort((a, b) => a.start.localeCompare(b.start))

  return {
    today,
    events,
    suggestions,
    suggestionsUpdated: (publisher as any).updated as string
  }
})
