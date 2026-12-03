const te = new TextEncoder();
const td = new TextDecoder();

export function toB64(u: Uint8Array): string {
  let s = '';
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s);
}
export function fromB64(s: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
const hex = (u: Uint8Array) => [...u].map((b) => b.toString(16).padStart(2, '0')).join('');

/** โทเคนสุ่มที่เดาไม่ได้ (ค่าเริ่มต้น 256 บิต) */
export function randomToken(bytes = 32): string {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export function randomCode(len = 6): string {
  const u = crypto.getRandomValues(new Uint8Array(len));
  return [...u].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const buf = typeof data === 'string' ? te.encode(data) : new Uint8Array(data);
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)));
}

const keyCache = new Map<string, Promise<CryptoKey>>();
function aesKey(raw: string): Promise<CryptoKey> {
  let k = keyCache.get(raw);
  if (!k) {
    if (!raw) throw new Error('ACCOUNT_ENC_KEY is not set');
    const bytes = fromB64(raw);
    if (bytes.length !== 32) throw new Error('ACCOUNT_ENC_KEY must be base64 of 32 bytes');
    k = crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
    keyCache.set(raw, k);
  }
  return k;
}

/** เข้ารหัสด้วย AES-256-GCM คืนค่า v1:base64(iv||ciphertext) */
export async function encryptSecret(rawKey: string, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(rawKey), te.encode(plain)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return 'v1:' + toB64(out);
}

export async function decryptSecret(rawKey: string, payload: string): Promise<string> {
  if (!payload.startsWith('v1:')) throw new Error('unknown secret format');
  const all = fromB64(payload.slice(3));
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await aesKey(rawKey), all.slice(12));
  return td.decode(pt);
}

// รหัสผ่านแอดมิน: PBKDF2-SHA256 (Workers รองรับสูงสุด 100,000 รอบ)
const PBKDF2_ITER = 100_000;
async function pbkdf2(pw: string, salt: Uint8Array<ArrayBuffer>, iter: number): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', te.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
}
export async function hashPassword(pw: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${PBKDF2_ITER}$${toB64(salt)}$${toB64(await pbkdf2(pw, salt, PBKDF2_ITER))}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, iterS, saltS, hashS] = stored.split('$');
  if (alg !== 'pbkdf2-sha256' || !iterS || !saltS || !hashS) return false;
  const got = await pbkdf2(pw, fromB64(saltS), Number(iterS));
  const want = fromB64(hashS);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}
