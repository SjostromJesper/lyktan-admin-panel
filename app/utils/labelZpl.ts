// ZPL for the foldable TCG single label: 38.1 × 25.4 mm on a Zebra ZD220 (203 dpi → 305 × 203 dots).
// The EAN-8 barcode on the left half ends up on the back of the toploader, the text on the right half on the
// front, with a fold zone of about 4 mm in the middle. Positions and sizes are fixed — do not adjust them here.
import { normalizeEan } from '#shared/utils/ean'

export type LabelZplInput = {
  /** EAN-8 (8 digits, or 7 without the check digit). */
  ean: string
  name: string
  /** Set and number. */
  set: string
  /** Sort tag, e.g. "Orange 3-044". */
  tag: string
  /** Price in kronor, without "kr". */
  price: string | number
  copies: number
}

export const LABEL_LIMITS = { ean: 8, name: 40, set: 24, tag: 16, price: 7 } as const

// ^FB prints text that doesn't fit on top of the last line, so the fields are cut to what actually fits.
// Advance widths of the printer's font 0 per 100 dots of font width (measured against Labelary).
const GLYPHS: [string, number][] = [
  ['0123456789"#$*L', 47.9], [' !\'(),./:;[]`’', 29.5], ['%+-<=>@~–', 92], ['&H', 60.8], ['?JvxykcXz', 44.2], ['ABKPXYZ', 55.3],
  ['CSV', 53.5], ['DGR', 59], ['EFT^_{|}', 49.8], ['I', 27.6], ['M', 75.6], ['NU', 60.8], ['OQ', 57.2], ['W', 81.1], ['\\', 47.9],
  ['a', 46.1], ['bdghnpqu', 49.8], ['eo', 47.9], ['ft', 27.6], ['ijl', 25.8], ['m', 75.6], ['r', 33.2], ['s', 42.4], ['w', 66.4],
  ['z', 38.7], ['…', 88]
]
const WIDTHS = new Map(GLYPHS.flatMap(([chars, width]) => Array.from(chars, (c) => [c, width] as const)))

// Small fonts render a few percent wider than the table because each glyph is rounded to whole dots.
const ROUNDING = 1.06

const textWidth = (text: string, fontWidth: number) =>
  Array.from(text).reduce((sum, c) => sum + (WIDTHS.get(c) ?? WIDTHS.get(c.normalize('NFD')[0]!) ?? 92), 0) * fontWidth * ROUNDING / 100

/** Number of lines the text takes in a field block (greedy word wrap, long words broken anywhere). */
const lineCount = (text: string, fontWidth: number, boxWidth: number) => {
  let lines = 1
  let line = ''
  for (const word of text.split(' ')) {
    const joined = line ? `${line} ${word}` : word
    if (textWidth(joined, fontWidth) <= boxWidth) {
      line = joined
      continue
    }
    if (line) lines++
    line = ''
    for (const c of word) {
      if (line && textWidth(line + c, fontWidth) > boxWidth) {
        lines++
        line = ''
      }
      line += c
    }
  }
  return lines
}

// NFC: pasted text can carry å as "a" + a separate ring, which the printer would not put together.
const clean = (value: unknown) => String(value ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
const trimTo = (value: unknown, max: number) => Array.from(clean(value)).slice(0, max).join('').trim()

const fit = (value: unknown, max: number, fontWidth: number, boxWidth: number, maxLines = 1) => {
  let chars = Array.from(trimTo(value, max))
  let text = chars.join('')
  while (chars.length && lineCount(text, fontWidth, boxWidth - 2) > maxLines) {
    chars = chars.slice(0, -1)
    text = `${chars.join('').trimEnd()}…`
  }
  return text
}

const encoder = new TextEncoder()

/**
 * Fields are printed with ^FH, so _ ^ ~ \ and everything outside ASCII are written as their UTF-8 bytes,
 * each as _XX (ä → _C3_A4). The ZPL is then plain ASCII, and ^CI28 turns the bytes back into characters.
 */
export const escapeZplField = (value: string) =>
  value.replace(/[_^~\\]|[^\x00-\x7F]/gu, (c) =>
    Array.from(encoder.encode(c), (byte) => `_${byte.toString(16).toUpperCase().padStart(2, '0')}`).join(''))

// Inside a field block (^FB) a lone backslash is swallowed as a control character, so it is doubled there.
const blockField = (value: string) => escapeZplField(value).replaceAll('_5C', '_5C_5C')

export const clampCopies = (copies: unknown) => Math.min(99, Math.max(1, Math.trunc(Number(copies)) || 1))

const priceText = (price: string | number) =>
  clean(typeof price === 'number' && !Number.isInteger(price) ? price.toFixed(2).replace('.', ',') : price)

/** A price is never shortened — it either fits or the label can't be made. */
export const priceFits = (price: string | number) => textWidth(`${priceText(price)} kr`, 33) <= 130

export const labelZpl = ({ ean, name, set, tag, price, copies }: LabelZplInput): string => {
  const code = normalizeEan(ean)
  // An empty code is allowed so the preview can be shown while the form is being filled in.
  if (!code && clean(ean)) throw new Error('Streckkoden måste vara en giltig EAN-8 (8 siffror med rätt kontrollsiffra).')
  if (!priceFits(price)) throw new Error('Priset får inte plats på etiketten.')

  return [
    '^XA',
    '^CI28',
    '^PW305',
    '^LL203',
    '^LH0,0',
    // Rotated, so the bars get their white margins within the label height. The printer adds the check digit.
    ...(code ? [`^FO34,34^BY2^B8R,92,Y,N^FD${code.slice(0, 7)}^FS`] : []),
    '^FO151,0^GB2,12,2^FS',
    '^FO151,191^GB2,12,2^FS',
    `^FO168,16^A0N,22,19^FB130,2,0,C^FH^FD${blockField(fit(name, LABEL_LIMITS.name, 19, 130, 2))}^FS`,
    `^FO168,64^A0N,17,15^FB130,1,0,C^FH^FD${blockField(fit(set, LABEL_LIMITS.set, 15, 130))}^FS`,
    '^FO172,90^GB122,30,30^FS',
    `^FO172,96^A0N,19,14^FR^FB122,1,0,C^FH^FD${blockField(fit(tag, LABEL_LIMITS.tag, 14, 122))}^FS`,
    `^FO168,138^A0N,40,33^FB130,1,0,C^FH^FD${blockField(priceText(price))} kr^FS`,
    `^PQ${clampCopies(copies)}`,
    '^XZ'
  ].join('\n')
}
