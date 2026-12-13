// Körs med: node --test server/utils/__tests__/portal2ProductCsv.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'

const { portal2ProductCsv } = await import('../portal2ProductCsv.ts')

const variant = (title, extra = {}) => ({
  title: 'Default Title', sku: null, barcode: null, price: '375.00', inventoryQuantity: 3,
  product: { title, handle: 'h', status: 'ACTIVE', vendor: 'V', productType: '', tags: ['a', 'b'] }, ...extra
})

test('en rad per variant, sorterat på namn, med svenskt format', () => {
  const lines = portal2ProductCsv([variant('Öl'), variant('Anka', { title: 'Röd', price: '12.50', barcode: '0012345' })]).split('\r\n')
  assert.equal(lines.length, 3)
  assert.equal(lines[1], '"Anka";"Röd";"";"0012345";"12,50";"3";"Aktiv";"";"V";"a, b";"h"')
  assert.equal(lines[2], '"Öl";"";"";"";"375";"3";"Aktiv";"";"V";"a, b";"h"')
})

test('citattecken och formler görs ofarliga, negativt lager förblir ett tal', () => {
  const row = portal2ProductCsv([variant('=1+1 "x"', { inventoryQuantity: -2 })]).split('\r\n')[1]
  assert.ok(row.startsWith(`"'=1+1 ""x""";`))
  assert.ok(row.includes(';"-2";'))
})
