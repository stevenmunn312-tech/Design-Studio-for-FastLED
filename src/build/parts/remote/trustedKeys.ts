// The Ed25519 public keys the app trusts to sign the parts index and part
// packages. See docs/design/parts-library.md#transport.
//
// Two keys, generated 2026-11-29 with `node scripts/parts/sign.mjs keygen`:
// `dsf-parts-1` signs everything published, and `dsf-parts-2` is a cold backup
// kept offline apart from it. If one is lost, the other signs an index that
// announces a successor (see `keyring.ts`), so no app release is needed. Their
// private halves never enter the repository; custody and the publishing steps
// are in docs/release/parts-publishing.md.

export interface TrustedKey {
  /** Short stable id, referenced by signatures. */
  keyId: string
  /** Raw 32-byte Ed25519 public key, base64url without padding. */
  publicKey: string
}

export const TRUSTED_KEYS: readonly TrustedKey[] = [
  { keyId: 'dsf-parts-1', publicKey: 'csgqZaXGyZLpegKQH_kPjE7NCwJcvKNNkqgsHp86EVA' },
  { keyId: 'dsf-parts-2', publicKey: 'WdxqapaKGVt6Fh-feeigCqb_yq-Dl9XwUoCQ5Pc1Mgk' },
]

/**
 * Base URL of the static host serving `index.json`, packages and renders: the
 * `design-studio-parts` R2 bucket on Cloudflare. With an empty base URL the
 * client never fetches, which is how the test suite runs (`src/test-utils/setup.ts`).
 */
export const PARTS_BASE_URL = 'https://parts.designstudioforfastled.com/'
