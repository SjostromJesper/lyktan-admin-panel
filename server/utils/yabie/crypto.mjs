// AES-256-GCM for the Yabie tokens stored in the database. The key is derived (HKDF) from a server secret,
// so the database alone is not enough to read them.
import { createCipheriv, createDecipheriv, randomBytes, hkdfSync } from 'node:crypto'

const secret = () => {
  const s = process.env.YABIE_TOKEN_KEY || process.env.NUXT_SESSION_PASSWORD
  if (!s) throw new Error('Saknar YABIE_TOKEN_KEY eller NUXT_SESSION_PASSWORD – tokens kan inte krypteras')
  return s
}
const key = () => Buffer.from(hkdfSync('sha256', secret(), 'yabie-membership-test', 'tokens-v1', 32))
const b64 = (buf) => Buffer.from(buf).toString('base64url')

export const encryptToken = (plain) => {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(), iv)
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()])
  return `v1.${b64(iv)}.${b64(cipher.getAuthTag())}.${b64(data)}`
}

export const decryptToken = (encrypted) => {
  const [version, iv, tag, data] = String(encrypted).split('.')
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Okänt tokenformat')
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'))
  decipher.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8')
}
