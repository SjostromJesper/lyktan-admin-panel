// Körs med: node --test server/utils/__tests__/portal2Medlemmar.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.createError = (o) => Object.assign(new Error(o.statusMessage), o)
const k = await import('../portal2Medlemmar.ts')
const bad = (fn, msg) => assert.throws(fn, (e) => e.statusCode === 400 && (!msg || msg.test(e.statusMessage)), String(msg))

test('kontaktuppgifter valideras och normaliseras', () => {
  const c = k.portal2ParseContact({ firstName: '  Anna  Maria ', lastName: 'Ek', email: ' ANNA@Exempel.SE ', phone: '070-123 45 67' })
  assert.deepEqual([c.first_name, c.last_name, c.email, c.phone], ['Anna Maria', 'Ek', 'anna@exempel.se', '070-123 45 67'])
  assert.equal(k.portal2ParseContact({ firstName: 'A', lastName: 'B', email: '', phone: '' }).email, null, 'tom e-post är tillåten (rensar)')
  bad(() => k.portal2ParseContact({ firstName: '', lastName: 'B' }), /Förnamn/)
  bad(() => k.portal2ParseContact({ firstName: 'A', lastName: 'B', email: 'inte-en-epost' }), /e-post/i)
  bad(() => k.portal2ParseContact({ firstName: 'A', lastName: 'B', phone: '12' }), /telefon/i)
  assert.deepEqual(k.portal2ParseContact({ email: 'x@y.se' }, true), { email: 'x@y.se' }, 'delvisa ändringar tar bara med det som skickats')
})
test('telefon jämförs på siffrorna, även med landskod', () => {
  assert.equal(k.portal2PhoneDigits('070-123 45 67'), '0701234567')
  assert.equal(k.portal2PhoneDigits('+46 70 123 45 67'), '0701234567'.replace(/^0/, '0'))
  assert.equal(k.portal2PhoneDigits('0046701234567'), '0701234567')
})
test('kontrollen av dubbletter namnger vem som har e-posten eller numret', async () => {
  const members = [{ id: 'a', first_name: 'Anna', last_name: 'Ek', email: 'anna@x.se', phone: '070-111 22 33' }, { id: 'b', first_name: 'Bo', last_name: 'Berg', email: null, phone: null }]
  const db = { from: () => ({ select: async () => ({ data: members, error: null }) }) }
  await assert.rejects(() => k.portal2AssertContactFree(db, { email: 'anna@x.se' }), (e) => e.statusCode === 409 && /Anna Ek/.test(e.statusMessage) && e.data.memberId === 'a')
  await assert.rejects(() => k.portal2AssertContactFree(db, { phone: '+46701112233' }), (e) => e.statusCode === 409 && e.data.memberId === 'a')
  await k.portal2AssertContactFree(db, { email: 'anna@x.se' }, 'a') // den egna raden räknas inte
  await k.portal2AssertContactFree(db, { email: 'ny@x.se', phone: '0709999999' })
})
test('XP-justering kräver heltal och anteckning', () => {
  assert.deepEqual(k.portal2ParseXpAdjust({ amount: '-50', note: ' Felregistrerat köp ', skillId: 'magic' }), { amount: -50, note: 'Felregistrerat köp', skillId: 'magic' })
  assert.equal(k.portal2ParseXpAdjust({ amount: 100, note: 'Tack för hjälpen', skillId: '' }).skillId, null)
  bad(() => k.portal2ParseXpAdjust({ amount: 0, note: 'abc' }), /heltal/)
  bad(() => k.portal2ParseXpAdjust({ amount: 1.5, note: 'abc' }), /heltal/)
  bad(() => k.portal2ParseXpAdjust({ amount: 5, note: 'a' }), /anteckning/i)
})
test('eventnyckel är stabil och bara a–z, siffror och bindestreck', () => {
  assert.equal(k.portal2EventKey('2026-11-20', 'Riftbound: Nexus Night'), '2026-11-20:riftbound-nexus-night')
  assert.equal(k.portal2EventKey('2026-11-20', 'Älvdans & Öl!'), '2026-11-20:alvdans-ol')
  assert.equal(k.portal2EventKey('2026-11-20', '???'), '2026-11-20:event')
  assert.match(k.portal2EventKey('2026-11-20', 'x'.repeat(200)), /^\d{4}-\d{2}-\d{2}:[a-z0-9-]{1,40}$/)
})
test('registrering av event: standardvärden, dubbletter och vinnare', () => {
  const e = k.portal2ParseEventXp({ title: ' Friday Night Magic ', date: '2026-11-20', skillId: 'magic', participants: [{ memberId: '11111111-1111-1111-1111-111111111111', winner: true }, { memberId: '22222222-2222-2222-2222-222222222222' }, { memberId: '11111111-1111-1111-1111-111111111111' }, { memberId: 'inte-id' }] })
  assert.deepEqual([e.title, e.participationXp, e.winnerXp, e.key, e.participants.length, e.participants[0].winner, e.participants[1].winner], ['Friday Night Magic', 50, 150, '2026-11-20:friday-night-magic', 2, true, false])
  const custom = k.portal2ParseEventXp({ title: 'Stor turnering', date: '2026-11-21', skillId: 'magic', participationXp: '100', winnerXp: 300, participants: [{ memberId: '11111111-1111-1111-1111-111111111111' }] })
  assert.deepEqual([custom.participationXp, custom.winnerXp], [100, 300])
  assert.equal(k.portal2ParseEventXp({ title: 'x', date: '2026-11-21', skillId: 'magic', participationXp: 0, participants: [{ memberId: '11111111-1111-1111-1111-111111111111' }] }).participationXp, 0, '0 XP för deltagande är tillåtet')
  const base = { title: 'x', date: '2026-11-20', skillId: 'magic', participants: [{ memberId: '11111111-1111-1111-1111-111111111111' }] }
  bad(() => k.portal2ParseEventXp({ ...base, title: '' }), /namn/i)
  bad(() => k.portal2ParseEventXp({ ...base, date: '20 nov' }), /datum/i)
  bad(() => k.portal2ParseEventXp({ ...base, date: '2026-13-45' }), /datum/i)
  bad(() => k.portal2ParseEventXp({ ...base, skillId: '' }), /spel/i)
  bad(() => k.portal2ParseEventXp({ ...base, participants: [] }), /deltagare/i)
  bad(() => k.portal2ParseEventXp({ ...base, participants: [{ memberId: 'x' }] }), /deltagare/i)
  bad(() => k.portal2ParseEventXp({ ...base, participationXp: -5 }), /XP/)
  bad(() => k.portal2ParseEventXp({ ...base, winnerXp: 'mycket' }), /XP/)
})

test('store credit: belopp och anteckning valideras', async () => {
  const c = await import('../portal2Credit.ts')
  assert.deepEqual(c.portal2ParseCreditAdjust({ deltaKr: '250,5', note: ' Tack för hjälpen ' }), { deltaKr: 250.5, note: 'Tack för hjälpen' })
  assert.equal(c.portal2ParseCreditAdjust({ deltaKr: -100, note: 'Rättelse' }).deltaKr, -100)
  bad(() => c.portal2ParseCreditAdjust({ deltaKr: 0, note: 'abc' }), /belopp/)
  bad(() => c.portal2ParseCreditAdjust({ deltaKr: 'x', note: 'abc' }), /belopp/)
  bad(() => c.portal2ParseCreditAdjust({ deltaKr: 5000000, note: 'abc' }), /belopp/)
  bad(() => c.portal2ParseCreditAdjust({ deltaKr: 10, note: 'a' }), /anteckning/i)
})
