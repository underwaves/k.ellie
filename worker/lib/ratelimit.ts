import { HttpError } from '../env';

/** จำกัดจำนวนคำขอแบบ fixed window เก็บใน D1 (ใช้ได้ทั้งเครื่องตัวเองและบนคลาวด์) */
export async function rateLimit(db: D1Database, key: string, limit: number, windowMs: number, now: number) {
  const window = Math.floor(now / windowMs) * windowMs;
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, window, count) VALUES (?1, ?2, 1)
       ON CONFLICT(key, window) DO UPDATE SET count = count + 1 RETURNING count`,
    )
    .bind(key, window)
    .first<{ count: number }>();
  if ((row?.count ?? 0) > limit) throw new HttpError(429, 'rate_limited', 'ส่งคำขอถี่เกินไป รอสักครู่แล้วลองใหม่');
}

/** ตรวจว่าเกินโควตาหรือยังโดยยังไม่บวกเพิ่ม (ใช้คู่กับ recordRateFailure เพื่อไม่นับครั้งที่รหัสผ่านถูก) */
export async function checkRateLimit(db: D1Database, key: string, limit: number, windowMs: number, now: number) {
  const window = Math.floor(now / windowMs) * windowMs;
  const row = await db
    .prepare(`SELECT count FROM rate_limits WHERE key = ?1 AND window = ?2`)
    .bind(key, window)
    .first<{ count: number }>();
  if ((row?.count ?? 0) >= limit) throw new HttpError(429, 'rate_limited', 'ส่งคำขอถี่เกินไป รอสักครู่แล้วลองใหม่');
}

export async function recordRateFailure(db: D1Database, key: string, windowMs: number, now: number) {
  const window = Math.floor(now / windowMs) * windowMs;
  await db
    .prepare(
      `INSERT INTO rate_limits (key, window, count) VALUES (?1, ?2, 1)
       ON CONFLICT(key, window) DO UPDATE SET count = count + 1`,
    )
    .bind(key, window)
    .run();
}

export async function clearRateLimit(db: D1Database, key: string) {
  await db.prepare(`DELETE FROM rate_limits WHERE key = ?1`).bind(key).run();
}
