// Portal 2.0 — produktexporten som CSV: en rad per variant, semikolon och decimalkomma så att den
// öppnas rätt i svensk Excel. Inga anrop här, så att den kan testas för sig.
export type ExportVariant = {
  title: string
  sku: string | null
  barcode: string | null
  price: string
  inventoryQuantity: number | null
  product: { title: string, handle: string, status: string, vendor: string | null, productType: string | null, tags: string[] }
}

const HEAD = ['Produkt', 'Variant', 'SKU', 'Streckkod', 'Pris (kr)', 'Lagersaldo', 'Status', 'Produkttyp', 'Leverantör', 'Taggar', 'Handle']
const STATUS: Record<string, string> = { ACTIVE: 'Aktiv', DRAFT: 'Utkast', ARCHIVED: 'Arkiverad' }

// Text som börjar med = + - @ skulle annars tolkas som en formel av kalkylprogrammet.
const text = (value: string | null | undefined) => {
  const s = String(value ?? '')
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
}
const cell = (value: string) => `"${value.replace(/"/g, '""')}"`

export const portal2ProductCsv = (variants: ExportVariant[]) => {
  const rows = [...variants]
    .sort((a, b) => a.product.title.localeCompare(b.product.title, 'sv'))
    .map((v) => [
      text(v.product.title),
      v.title === 'Default Title' ? '' : text(v.title),
      text(v.sku),
      text(v.barcode),
      Number(v.price).toFixed(2).replace(/\.00$/, '').replace('.', ','),
      String(v.inventoryQuantity ?? 0),
      STATUS[v.product.status] ?? v.product.status,
      text(v.product.productType),
      text(v.product.vendor),
      text(v.product.tags.join(', ')),
      text(v.product.handle)
    ])

  return [HEAD, ...rows].map((row) => row.map(cell).join(';')).join('\r\n')
}
