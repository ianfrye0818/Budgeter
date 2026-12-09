import { describe, expect, it } from 'vitest'

import { decryptSecret, encryptSecret, SecretKeyError } from './secrets'

const KEY = 'k'.repeat(32)

describe('secrets', () => {
  it('round-trips and never repeats ciphertext', () => {
    const a = encryptSecret('access-production-123', KEY)
    const b = encryptSecret('access-production-123', KEY)
    expect(a).not.toBe(b)
    expect(a).not.toContain('access-production')
    expect(decryptSecret(a, KEY)).toBe('access-production-123')
  })

  it('refuses a short key, the wrong key, and altered values', () => {
    expect(() => encryptSecret('x', 'short')).toThrow(SecretKeyError)
    const sealed = encryptSecret('token', KEY)
    expect(() => decryptSecret(sealed, 'z'.repeat(32))).toThrow(SecretKeyError)
    const parts = sealed.split(':')
    parts[3] = Buffer.from('tampered').toString('base64')
    expect(() => decryptSecret(parts.join(':'), KEY)).toThrow(SecretKeyError)
  })
})
