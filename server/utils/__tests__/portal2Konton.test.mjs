// Körs med: node --test server/utils/__tests__/portal2Konton.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.createError = (o) => Object.assign(new Error(o.statusMessage), o)
const k = await import('../portal2Konton.ts')

const bad = (fn, msg) => assert.throws(fn, (e) => e.statusCode === 400 && (!msg || msg.test(e.statusMessage)), String(msg))

test('automatisk achievement kräver regel och antal', () => {
  const ok = k.portal2ParseAchievement({ name: ' Stammis ', kind: 'auto', ruleType: 'events', ruleThreshold: '10', ruleSkillId: 'magic', rewardXp: '50' })
  assert.deepEqual([ok.name, ok.kind, ok.rule_type, ok.rule_threshold, ok.rule_skill_id, ok.reward_xp], ['Stammis', 'auto', 'events', 10, 'magic', 50])
  bad(() => k.portal2ParseAchievement({ name: 'x', kind: 'auto' }), /regel/)
  bad(() => k.portal2ParseAchievement({ name: 'x', kind: 'auto', ruleType: 'purchases' }), /antal/i)
  bad(() => k.portal2ParseAchievement({ name: 'x', kind: 'auto', ruleType: 'purchases', ruleThreshold: 0 }), /antal/i)
  bad(() => k.portal2ParseAchievement({ name: 'x', kind: 'auto', ruleType: 'skill_level', ruleThreshold: 3 }), /spel/i)
  bad(() => k.portal2ParseAchievement({ name: '', kind: 'manual' }), /namn/i)
  bad(() => k.portal2ParseAchievement({ name: 'x', kind: 'konstig' }), /typ/i)
})
test('konto-regeln behöver inget antal, spel gäller bara för rätt regler', () => {
  const a = k.portal2ParseAchievement({ name: 'Första steget', kind: 'auto', ruleType: 'account', ruleThreshold: 5, ruleSkillId: 'magic' })
  assert.deepEqual([a.rule_threshold, a.rule_skill_id], [null, null])
  const b = k.portal2ParseAchievement({ name: 'x', kind: 'auto', ruleType: 'purchases', ruleThreshold: 3, ruleSkillId: 'magic' })
  assert.equal(b.rule_skill_id, null, 'köp gäller inget enskilt spel')
})
test('manuell och QR-achievement har ingen regel', () => {
  for (const kind of ['manual', 'qr']) {
    const a = k.portal2ParseAchievement({ name: 'x', kind, ruleType: 'purchases', ruleThreshold: 3 })
    assert.deepEqual([a.rule_type, a.rule_threshold, a.rule_skill_id], [null, null, null])
  }
})
test('tidsfönster och gränser', () => {
  const a = k.portal2ParseAchievement({ name: 'x', kind: 'qr', availableFrom: '2026-11-20T17:00:00+01:00', availableUntil: '2026-11-20T23:00:00+01:00', maxAwards: '40' })
  assert.deepEqual([a.available_from, a.available_until, a.max_awards], ['2026-11-20T16:00:00.000Z', '2026-11-20T22:00:00.000Z', 40])
  bad(() => k.portal2ParseAchievement({ name: 'x', kind: 'qr', availableFrom: '2026-11-21T00:00:00Z', availableUntil: '2026-11-20T00:00:00Z' }), /före/)
  bad(() => k.portal2ParseAchievement({ name: 'x', kind: 'qr', availableFrom: 'inte-ett-datum' }), /datum/i)
  bad(() => k.portal2ParseAchievement({ name: 'x', kind: 'qr', maxAwards: 0 }), /max/i)
  bad(() => k.portal2ParseAchievement({ name: 'x', kind: 'qr', rewardXp: -5 }), /XP/)
  assert.equal(k.portal2ParseAchievement({ name: 'x', kind: 'qr', availableFrom: '', maxAwards: '' }).available_from, null)
})
test('partiella ändringar tar bara med det som skickats', () => {
  assert.deepEqual(k.portal2ParseAchievement({ active: false }, true), { active: false })
  assert.deepEqual(k.portal2ParseAchievement({ name: 'Nytt' }, true), { name: 'Nytt' })
})
test('QR-koder: rätt format, slumpade och unika', () => {
  const codes = new Set(Array.from({ length: 5000 }, () => k.portal2RandomCode()))
  assert.equal(codes.size, 5000)
  for (const c of [...codes].slice(0, 200)) assert.match(c, /^[A-Za-z0-9]{12}$/)
  assert.doesNotMatch([...codes].join(''), /[l1O0I]/, 'inga förväxlingsbara tecken')
})
test('kodparametrar', () => {
  assert.deepEqual(k.portal2ParseCode({ label: ' Disken ', maxUses: '50', validUntil: '' }), { label: 'Disken', valid_from: null, valid_until: null, max_uses: 50 })
  bad(() => k.portal2ParseCode({ maxUses: 0 }), /max/i)
  bad(() => k.portal2ParseCode({ validFrom: '2026-11-21T00:00:00Z', validUntil: '2026-11-20T00:00:00Z' }), /före/)
})
test('nya spel: id av namnet, färger och nyckelord', () => {
  assert.equal(k.portal2SkillSlug('Star Wars: Unlimited'), 'starwarsunlimited')
  assert.equal(k.portal2SkillSlug('Älvdans & Öl'), 'alvdansol')
  assert.equal(k.portal2SkillSlug('!'), '')
  const s = k.portal2ParseSkill({ name: 'Lorcana', abbr: 'lor', bg: '#aabbcc', fg: '#112233', keywords: ' Lorcana , disney lorcana, lorcana ' })
  assert.deepEqual([s.abbr, s.bg, s.fg, s.keywords], ['LOR', '#AABBCC', '#112233', ['lorcana', 'disney lorcana']])
  bad(() => k.portal2ParseSkill({ name: 'x', bg: 'röd', fg: '#000000' }), /färg/i)
  for (const [bg, fg] of k.PALETTE) { assert.match(bg, /^#[0-9A-F]{6}$/); assert.match(fg, /^#[0-9A-F]{6}$/) }
})
test('belöningar', () => {
  const r = k.portal2ParseReward({ name: 'Förtur', skillId: 'riftbound', minLevel: '5', shopifyProductId: ' 123 ' })
  assert.deepEqual([r.name, r.skill_id, r.min_level, r.shopify_product_id], ['Förtur', 'riftbound', 5, '123'])
  assert.equal(k.portal2ParseReward({ name: 'x', skillId: '', minLevel: 3 }).skill_id, null, 'tomt = kontots level')
  bad(() => k.portal2ParseReward({ name: 'x', minLevel: 0 }), /level/i)
  bad(() => k.portal2ParseReward({ name: 'x', minLevel: 51 }), /level/i)
})

test('"köp 1000 Monster": produkt- eller kategorifilter med mått', () => {
  const a = k.portal2ParseAchievement({ name: '1000 Monster', kind: 'auto', ruleType: 'purchased', ruleThreshold: '1000', filterType: 'product', filterValue: ' 11153293050183 ', filterLabel: 'Monster Energy', ruleMeasure: 'units', ruleSkillId: 'magic' })
  assert.deepEqual([a.rule_type, a.rule_threshold, a.filter_type, a.filter_value, a.filter_label, a.rule_measure, a.rule_skill_id], ['purchased', 1000, 'product', '11153293050183', 'Monster Energy', 'units', null])
  const b = k.portal2ParseAchievement({ name: 'Brädspelsfantast', kind: 'auto', ruleType: 'purchased', ruleThreshold: 5000, filterType: 'collection', filterValue: 'bradspel', ruleMeasure: 'kr' })
  assert.deepEqual([b.filter_type, b.filter_value, b.filter_label, b.rule_measure], ['collection', 'bradspel', 'bradspel', 'kr'], 'etiketten faller tillbaka på värdet')
  bad(() => k.portal2ParseAchievement({ name: 'x', kind: 'auto', ruleType: 'purchased', ruleThreshold: 10, filterValue: 'a' }), /vad som ska räknas/i)
  bad(() => k.portal2ParseAchievement({ name: 'x', kind: 'auto', ruleType: 'purchased', ruleThreshold: 10, filterType: 'galen', filterValue: 'a' }), /vad som ska räknas/i)
  bad(() => k.portal2ParseAchievement({ name: 'x', kind: 'auto', ruleType: 'purchased', ruleThreshold: 10, filterType: 'tag', filterValue: '  ' }), /produkt eller kategori/i)
  bad(() => k.portal2ParseAchievement({ name: 'x', kind: 'auto', ruleType: 'purchased', filterType: 'tag', filterValue: 'a' }), /antal/i)
})
test('filter rensas när regeln byts eller typen inte är automatisk', () => {
  const swapped = k.portal2ParseAchievement({ name: 'x', kind: 'auto', ruleType: 'events', ruleThreshold: 3, filterType: 'tag', filterValue: 'a', ruleMeasure: 'kr' })
  assert.deepEqual([swapped.filter_type, swapped.filter_value, swapped.rule_measure], [null, null, 'units'])
  const manual = k.portal2ParseAchievement({ name: 'x', kind: 'manual', ruleType: 'purchased', filterType: 'tag', filterValue: 'a' })
  assert.deepEqual([manual.rule_type, manual.filter_type], [null, null])
})

test('"namnet innehåller" är ett giltigt filter', () => {
  const a = k.portal2ParseAchievement({ name: '1000 Monster', kind: 'auto', ruleType: 'purchased', ruleThreshold: 1000, filterType: 'title', filterValue: ' monster ', ruleMeasure: 'units' })
  assert.deepEqual([a.filter_type, a.filter_value, a.filter_label], ['title', 'monster', 'monster'])
})
test('kassaköp: rader valideras och beloppet är radens summa', () => {
  const lines = k.portal2ParseKassaLines([{ title: ' Monster Ultra ', quantity: '3', amountKr: '75,50', tags: 'Energidryck, monster, energidryck' }, { title: 'Chips', quantity: 1, amountKr: 0 }])
  assert.deepEqual(lines[0], { title: 'Monster Ultra', productId: null, quantity: 3, amountCents: 7550, tags: ['energidryck', 'monster'] })
  const withProduct = k.portal2ParseKassaLines([{ productId: '123456', title: '', quantity: 2, amountKr: 50 }])
  assert.equal(withProduct[0].productId, '123456', 'en Shopify-produkt behöver inget eget namn')
  bad(() => k.portal2ParseKassaLines([{ productId: 'abc', title: 'x', quantity: 1, amountKr: 5 }]), /ogiltig produkt/)
  assert.equal(lines[1].amountCents, 0)
  assert.equal(k.portal2KassaXp(7550), 75, 'hela kronor, avrundat nedåt')
  assert.equal(k.portal2KassaXp(99), 0)
  bad(() => k.portal2ParseKassaLines([]), /minst en rad/)
  bad(() => k.portal2ParseKassaLines('x'), /minst en rad/)
  bad(() => k.portal2ParseKassaLines([{ title: '', quantity: 1, amountKr: 5 }]), /Rad 1/)
  bad(() => k.portal2ParseKassaLines([{ title: 'x', quantity: 0, amountKr: 5 }]), /antal/)
  bad(() => k.portal2ParseKassaLines([{ title: 'x', quantity: 1.5, amountKr: 5 }]), /antal/)
  bad(() => k.portal2ParseKassaLines([{ title: 'x', quantity: 1, amountKr: -1 }]), /summan/)
  bad(() => k.portal2ParseKassaLines([{ title: 'x', quantity: 1, amountKr: 'abc' }]), /summan/)
  bad(() => k.portal2ParseKassaLines(Array.from({ length: 31 }, () => ({ title: 'x', quantity: 1, amountKr: 1 }))), /30/)
})
test('snabbval för butiksprodukter', () => {
  const i = k.portal2ParseShopItem({ name: ' Monster Energy ', priceKr: '25,5', tags: 'Energidryck, Monster' })
  assert.deepEqual([i.name, i.price_kr, i.tags], ['Monster Energy', 25.5, ['energidryck', 'monster']])
  assert.equal(k.portal2ParseShopItem({ name: 'Chips', priceKr: '' }).price_kr, null)
  bad(() => k.portal2ParseShopItem({ name: '' }), /namn/i)
  bad(() => k.portal2ParseShopItem({ name: 'x', priceKr: -3 }), /pris/i)
  assert.deepEqual(k.portal2ParseShopItem({ active: false }, true), { active: false })
})
