// EAN-8 for the single labels. Codes start with 2, the range reserved for a shop's own use.
export const eanCheckDigit = (seven: string) => {
  const sum = Array.from(seven).reduce((total, digit, i) => total + Number(digit) * (i % 2 === 0 ? 3 : 1), 0)
  return String((10 - (sum % 10)) % 10)
}

/** The full 8-digit code, or null if it isn't one. Seven digits get their check digit added. */
export const normalizeEan = (value: unknown): string | null => {
  const digits = String(value ?? '').replace(/\s/g, '')
  if (!/^\d{7,8}$/.test(digits)) return null
  const full = digits.slice(0, 7) + eanCheckDigit(digits.slice(0, 7))
  return digits.length === 8 && digits !== full ? null : full
}

export const randomEan = () => {
  const random = crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000
  const seven = `2${String(random).padStart(6, '0')}`
  return seven + eanCheckDigit(seven)
}
