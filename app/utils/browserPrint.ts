// Sends ZPL straight to the default printer through Zebra Browser Print, a helper program running on the
// counter computer. Unlike printZpl (zpl.ts) it never falls back to a download: it reports what went wrong.
export const BROWSER_PRINT_URL = 'http://127.0.0.1:9100'

export const browserPrint = async (zpl: string, baseUrl: string = BROWSER_PRINT_URL): Promise<{ printer: string }> => {
  const base = (baseUrl.trim() || BROWSER_PRINT_URL).replace(/\/+$/, '')
  const unreachable = 'Hittar inte Browser Print – är programmet igång?'

  let device: any = null
  try {
    // The first call may wait for the user to allow this site in Browser Print, hence the generous timeout.
    const res = await fetch(`${base}/default?type=printer`, { signal: AbortSignal.timeout(15_000) })
    if (!res.ok) throw new Error(String(res.status))
    const text = await res.text()
    device = text.trim() ? JSON.parse(text) : null
  } catch {
    throw new Error(unreachable)
  }
  if (!device?.uid) throw new Error('Browser Print har ingen standardskrivare. Välj Zebra-skrivaren som "Default Device" i Browser Print.')

  let res: Response
  try {
    // text/plain keeps this a "simple" request, so the browser sends no CORS preflight.
    res = await fetch(`${base}/write`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ device, data: zpl }), signal: AbortSignal.timeout(15_000) })
  } catch {
    throw new Error(unreachable)
  }
  if (!res.ok) throw new Error(`Skrivaren tog inte emot etiketten (${res.status}). Kontrollera att den är på och inkopplad.`)

  return { printer: String(device.name ?? device.uid) }
}
