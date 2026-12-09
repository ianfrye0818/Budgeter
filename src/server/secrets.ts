/**
 * Encrypting secrets at rest (Plaid access tokens) with AES-256-GCM.
 *
 * The key comes from BUDGET_SECRET_KEY: any random string of at least 32
 * characters (e.g. `openssl rand -base64 32`). It is hashed to 32 bytes.
 * Lose it and the stored tokens can't be read: banks then need linking again,
 * nothing else is affected. Database backups hold only the encrypted form.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

const VERSION = 'v1'
export const MIN_SECRET_KEY_LENGTH = 32

export class SecretKeyError extends Error {}

function keyBytes(secretKey: string) {
  if (secretKey.length < MIN_SECRET_KEY_LENGTH) {
    throw new SecretKeyError(`BUDGET_SECRET_KEY must be at least ${MIN_SECRET_KEY_LENGTH} characters`)
  }
  return createHash('sha256').update(secretKey, 'utf8').digest()
}

/** "v1:<iv>:<tag>:<ciphertext>", all base64. */
export function encryptSecret(plain: string, secretKey: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', keyBytes(secretKey), iv)
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return [VERSION, iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join(':')
}

/** Throws SecretKeyError when the value was tampered with or encrypted with another key. */
export function decryptSecret(sealed: string, secretKey: string) {
  const [version, iv, tag, ct] = sealed.split(':')
  if (version !== VERSION || !iv || !tag || ct === undefined) throw new SecretKeyError('Unrecognized encrypted value')
  try {
    const decipher = createDecipheriv('aes-256-gcm', keyBytes(secretKey), Buffer.from(iv, 'base64'))
    decipher.setAuthTag(Buffer.from(tag, 'base64'))
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8')
  } catch (e) {
    if (e instanceof SecretKeyError) throw e
    throw new SecretKeyError('Could not decrypt: the secret key changed or the value was altered')
  }
}
