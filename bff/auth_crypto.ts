import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/**
 * Cryptographic helpers for Partner customer accounts & sessions.
 * Uses strictly Node.js built-in `node:crypto` (ZERO external auth deps, ZERO plaintext passwords).
 */

const SCRYPT_KEY_LEN = 64;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

export function normalize_phone(raw: string): string {
  const trimmed = raw.trim().replace(/[\s\-()]/g, "");
  if (!/^\+?[0-9]{6,20}$/.test(trimmed)) {
    throw new Error("INVALID_PHONE");
  }
  return trimmed;
}

export function hash_password(password: string): string {
  if (typeof password !== "string" || password.length < 8) {
    throw new Error("PASSWORD_TOO_SHORT");
  }
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, SCRYPT_KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  }).toString("hex");
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived}`;
}

export function verify_password(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return false;
  }
  const n = Number.parseInt(parts[1] ?? "", 10);
  const r = Number.parseInt(parts[2] ?? "", 10);
  const p = Number.parseInt(parts[3] ?? "", 10);
  const salt = parts[4] ?? "";
  const expectedHex = parts[5] ?? "";
  if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p) || !salt || !expectedHex) {
    return false;
  }
  try {
    const actual = scryptSync(password, salt, expectedHex.length / 2, { N: n, r, p });
    const expected = Buffer.from(expectedHex, "hex");
    if (actual.length !== expected.length) {
      return false;
    }
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function generate_session_token(): string {
  return randomBytes(32).toString("base64url");
}

export function hash_session_token(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf-8").digest("hex");
}
