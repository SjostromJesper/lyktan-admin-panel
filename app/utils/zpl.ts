// ZPL for the shelf labels: 38 × 25 mm on a Zebra ZD220 (203 dpi → 304 × 200 dots).
// QR code with the label code, the code in plain text, and card name + details.
export type LabelSpec = { code: string, name: string, info: string }

const clean = (text: string) => text.replace(/[\^~\\]/g, ' ').replace(/\s+/g, ' ').trim()

export const zplLabel = (label: LabelSpec) => [
  '^XA',
  '^CI28',
  '^PW304',
  '^LL200',
  '^LH0,0',
  `^FO14,14^BQN,2,5^FDQA,${clean(label.code)}^FS`,
  `^FO150,22^A0N,32,32^FD${clean(label.code)}^FS`,
  `^FO150,62^A0N,22,22^FB148,4,0,L,0^FD${clean(label.name).slice(0, 40)}\\&${clean(label.info).slice(0, 30)}^FS`,
  '^XZ'
].join('\n')

export const zplLabels = (labels: LabelSpec[]) => labels.map(zplLabel).join('\n')

/**
 * Sends ZPL to a Zebra printer through Zebra Browser Print (a local helper on
 * this computer). If it isn't running, the ZPL is downloaded as a file
 * instead, so the labels are never lost.
 */
export const printZpl = async (zpl: string, filename = 'etiketter.zpl', printerName?: string): Promise<'printed' | 'downloaded'> => {
  try {
    const signal = AbortSignal.timeout(2500)
    let device: any = null
    if (printerName) {
      const available = await (await fetch('http://localhost:9100/available', { signal })).json()
      device = (available?.printer ?? []).find((p: any) => String(p.name ?? '').toLowerCase().includes(printerName.toLowerCase())) ?? null
    }
    if (!device) device = await (await fetch('http://localhost:9100/default', { signal })).json()

    if (device?.uid) {
      const res = await fetch('http://localhost:9100/write', { method: 'POST', body: JSON.stringify({ device, data: zpl }), signal })
      if (res.ok) return 'printed'
    }
  } catch {
    // Browser Print not available — fall through to the download.
  }

  const url = URL.createObjectURL(new Blob([zpl], { type: 'text/plain' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
  return 'downloaded'
}
