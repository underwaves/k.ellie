import type { OrderStatus } from '../../shared/catalog';
import { HttpError } from '../env';
import { decryptSecret, encryptSecret, hashPassword, randomToken, sha256Hex, verifyPassword } from '../lib/crypto';
import { checkRateLimit, clearRateLimit, rateLimit, recordRateFailure } from '../lib/ratelimit';
import { allocateStatements, type Ctx } from './orders';
import { getSettings } from './settings';

export const SESSION_COOKIE = 'ellie_admin';
const SESSION_MS = 12 * 3_600_000;
const BKK_OFFSET = 7 * 3_600_000;

export async function hasAnyAdmin(ctx: Ctx): Promise<boolean> {
  const row = await ctx.env.DB.prepare('SELECT 1 AS ok FROM admins LIMIT 1').first<{ ok: number }>();
  return !!row;
}

/** ตั้งค่าเจ้าของร้านคนแรกผ่านหน้าเว็บ (ทำงานได้เฉพาะตอนที่ยังไม่มีแอดมินเลยแม้แต่คนเดียวเท่านั้น) */
export async function bootstrapAdmin(ctx: Ctx, email: unknown, password: unknown, ip: string) {
  const db = ctx.env.DB;
  const now = ctx.now();
  await rateLimit(db, `bootstrap:ip:${ip}`, 5, 15 * 60_000, now);

  const e = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const pw = typeof password === 'string' ? password : '';
  if (!/^\S+@\S+\.\S+$/.test(e)) throw new HttpError(400, 'bad_email', 'รูปแบบอีเมลไม่ถูกต้อง');
  if (pw.length < 10) throw new HttpError(400, 'weak_password', 'รหัสผ่านต้องยาวอย่างน้อย 10 ตัวอักษร');

  const id = crypto.randomUUID();
  const pwHash = await hashPassword(pw);
  const ins = await db
    .prepare(
      `INSERT INTO admins (id, email, password_hash, created_at)
       SELECT ?1, ?2, ?3, ?4 WHERE NOT EXISTS (SELECT 1 FROM admins)`,
    )
    .bind(id, e, pwHash, now)
    .run();

  if (!ins.meta.changes) {
    throw new HttpError(403, 'already_initialized', 'ระบบมีผู้ดูแลอยู่แล้ว กรุณาเข้าสู่ระบบตามปกติ');
  }

  const token = randomToken(32);
  await db
    .prepare('INSERT INTO admin_sessions (token_hash, admin_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)')
    .bind(await sha256Hex(token), id, now + SESSION_MS, now)
    .run();
  return { token, maxAge: SESSION_MS / 1000, admin: { id, email: e } };
}

export async function changePassword(ctx: Ctx, adminId: string, currentPw: unknown, newPw: unknown) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const rlKey = `pwchange:${adminId}`;
  await checkRateLimit(db, rlKey, 5, 15 * 60_000, now);

  const cur = typeof currentPw === 'string' ? currentPw : '';
  const next = typeof newPw === 'string' ? newPw : '';
  if (next.length < 10) throw new HttpError(400, 'weak_password', 'รหัสผ่านใหม่ต้องยาวอย่างน้อย 10 ตัวอักษร');

  const row = await db.prepare('SELECT password_hash FROM admins WHERE id = ?').bind(adminId).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(cur, row.password_hash))) {
    await recordRateFailure(db, rlKey, 15 * 60_000, now);
    throw new HttpError(401, 'bad_password', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
  }
  await clearRateLimit(db, rlKey);
  const nextHash = await hashPassword(next);
  await db.batch([
    db.prepare('UPDATE admins SET password_hash = ?2 WHERE id = ?1').bind(adminId, nextHash),
    db.prepare('DELETE FROM admin_sessions WHERE admin_id = ?1').bind(adminId),
  ]);
  const token = randomToken(32);
  await db
    .prepare('INSERT INTO admin_sessions (token_hash, admin_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)')
    .bind(await sha256Hex(token), adminId, now + SESSION_MS, now)
    .run();
  return { token, maxAge: SESSION_MS / 1000 };
}

export async function login(ctx: Ctx, email: unknown, password: unknown, ip: string) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const e = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const ipKey = `login:ip:${ip}`;
  const pairKey = `login:ip_email:${ip}:${e}`;
  await checkRateLimit(db, ipKey, 10, 15 * 60_000, now);
  await checkRateLimit(db, pairKey, 5, 15 * 60_000, now);
  const admin = await db.prepare('SELECT id, email, password_hash FROM admins WHERE email = ?').bind(e).first<{ id: string; email: string; password_hash: string }>();
  // คำนวณ hash เสมอเพื่อไม่ให้เวลาตอบบอกได้ว่ามีอีเมลนี้หรือไม่
  const ok = await verifyPassword(typeof password === 'string' ? password : '', admin?.password_hash ?? 'pbkdf2-sha256$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
  if (!admin || !ok) {
    await recordRateFailure(db, ipKey, 15 * 60_000, now);
    await recordRateFailure(db, pairKey, 15 * 60_000, now);
    throw new HttpError(401, 'bad_login', 'อีเมลหรือรหัสผ่านไม่ถูกต้อง');
  }
  await clearRateLimit(db, pairKey);
  const token = randomToken(32);
  await db
    .prepare('INSERT INTO admin_sessions (token_hash, admin_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)')
    .bind(await sha256Hex(token), admin.id, now + SESSION_MS, now)
    .run();
  return { token, maxAge: SESSION_MS / 1000, admin: { id: admin.id, email: admin.email } };
}

export async function sessionAdmin(ctx: Ctx, token: string | undefined) {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  return ctx.env.DB.prepare(
    `SELECT a.id, a.email FROM admin_sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ? AND s.expires_at > ?`,
  )
    .bind(await sha256Hex(token), ctx.now())
    .first<{ id: string; email: string }>();
}

export async function logout(ctx: Ctx, token: string | undefined) {
  if (token) await ctx.env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
}

export async function dashboard(ctx: Ctx) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const dayStart = Math.floor((now + BKK_OFFSET) / 86_400_000) * 86_400_000 - BKK_OFFSET;
  const sold = `('delivered','claim_open','claim_closed')`;
  const [today, avail, claims, review] = await db.batch<any>([
    db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(price_thb),0) AS total FROM orders WHERE delivered_at >= ? AND status IN ${sold}`).bind(dayStart),
    db.prepare(`SELECT COUNT(*) AS n FROM accounts WHERE status = 'available' OR (status = 'reserved' AND reserved_until < ?)`).bind(now),
    db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE status = 'claim_open'`),
    db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE status = 'manual_review'`),
  ]);
  return {
    salesToday: today.results[0].total as number,
    ordersToday: today.results[0].n as number,
    available: avail.results[0].n as number,
    openClaims: claims.results[0].n as number,
    manualReview: review.results[0].n as number,
  };
}

export async function stock(ctx: Ctx) {
  const now = ctx.now();
  const { results } = await ctx.env.DB.prepare(
    `SELECT p.id, p.app_id, p.days, p.price_thb, p.is_active,
       SUM(CASE WHEN a.status = 'available' OR (a.status = 'reserved' AND a.reserved_until < ?1) THEN 1 ELSE 0 END) AS available,
       SUM(CASE WHEN a.status = 'reserved' AND a.reserved_until >= ?1 THEN 1 ELSE 0 END) AS reserved,
       SUM(CASE WHEN a.status = 'sold' THEN 1 ELSE 0 END) AS sold,
       SUM(CASE WHEN a.status = 'disabled' THEN 1 ELSE 0 END) AS disabled
     FROM packages p
     LEFT JOIN apps ap ON ap.id = p.app_id
     LEFT JOIN accounts a ON a.package_id = p.id
     GROUP BY p.id ORDER BY COALESCE(ap.sort_order, 99), p.days, p.sort_order`,
  )
    .bind(now)
    .all();
  return results.map((r: any) => ({
    id: r.id,
    appId: r.app_id,
    days: r.days,
    price: r.price_thb,
    active: !!r.is_active,
    available: r.available ?? 0,
    reserved: r.reserved ?? 0,
    sold: r.sold ?? 0,
    disabled: r.disabled ?? 0,
  }));
}

export async function listAccounts(ctx: Ctx, packageId: string) {
  const now = ctx.now();
  await ctx.env.DB.prepare(
    `UPDATE accounts SET status = 'available', order_id = NULL, reserved_until = NULL, updated_at = ?2
     WHERE package_id = ?1 AND status = 'reserved' AND reserved_until < ?2`,
  )
    .bind(packageId, now)
    .run();
  const { results } = await ctx.env.DB.prepare(
    `SELECT a.id, a.country_code, a.phone, a.status, a.reserved_until, a.sold_at, a.created_at, o.code AS order_code
     FROM accounts a LEFT JOIN orders o ON o.id = a.order_id
     WHERE a.package_id = ? ORDER BY a.created_at DESC LIMIT 300`,
  )
    .bind(packageId)
    .all();
  return results;
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim() : '').slice(0, max + 1);

/** เพิ่มบัญชีเข้าสต็อก รับหลายบรรทัดได้ รูปแบบ "รหัสประเทศ,เบอร์,รหัส" / "เบอร์,รหัส" หรือเดี่ยว (รองรับบัญชีหาร ซ้ำเบอร์เดิมได้ และระบุจำนวนสิทธิ์ count ได้) */
export async function addAccounts(ctx: Ctx, body: any) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const pkg = await db.prepare('SELECT p.id, p.app_id, a.name AS app_name FROM packages p JOIN apps a ON a.id = p.app_id WHERE p.id = ?').bind(body?.packageId).first<{ id: string; app_id: string; app_name: string }>();
  if (!pkg) throw new HttpError(404, 'bad_package', 'ไม่พบแพ็กเกจ');
  const settings = await getSettings(db);
  const configured = settings.deliveryFields[pkg.app_id];
  const isXingtu = /xvip|xsvip|xingtu|醒图/i.test(`${pkg.app_id} ${pkg.app_name}`);
  const isMeitu = /meitu/i.test(`${pkg.app_id} ${pkg.app_name}`);
  const passwordRequired = configured?.password.enabled ?? !isXingtu;
  const countryCodeEnabled = configured?.countryCode?.enabled ?? isMeitu;
  let items: { countryCode: string; phone: string; password: string }[] = [];
  if (typeof body?.bulk === 'string' && body.bulk.trim()) {
    items = body.bulk
      .split(/\r?\n/)
      .map((l: string) => l.trim())
      .filter(Boolean)
      .map((l: string) => {
        if (!passwordRequired) return { countryCode: '', phone: l.trim(), password: '' };
        const m = l.split(/[,\t]/);
        if (countryCodeEnabled && m.length >= 3 && /^\+?\d{1,5}$/.test((m[0] ?? '').trim())) {
          return { countryCode: (m[0] ?? '').trim(), phone: (m[1] ?? '').trim(), password: m.slice(2).join(',').trim() };
        }
        const first = (m[0] ?? '').trim();
        const pw = m.slice(1).join(',').trim();
        const splitPlus = countryCodeEnabled ? first.match(/^(\+\d{1,5})\s+(.+)$/) : null;
        if (splitPlus) {
          return { countryCode: splitPlus[1], phone: splitPlus[2].trim(), password: pw };
        }
        return { countryCode: '', phone: first, password: pw };
      });
  } else {
    const count = body?.count !== undefined ? Math.round(Number(body.count)) : 1;
    if (!Number.isFinite(count) || count < 1 || count > 500) {
      throw new HttpError(400, 'bad_input', 'จำนวนสิทธิ์ต้องอยู่ระหว่าง 1–500');
    }
    let cc = clean(body?.countryCode, 16);
    let ph = clean(body?.phone, 500);
    if (!cc && countryCodeEnabled) {
      const splitPlus = ph.match(/^(\+\d{1,5})\s+(.+)$/);
      if (splitPlus) {
        cc = splitPlus[1];
        ph = splitPlus[2].trim();
      }
    }
    const single = { countryCode: cc, phone: ph, password: clean(body?.password, 100) };
    items = Array.from({ length: count }, () => ({ ...single }));
  }
  if (!items.length || items.length > 500) throw new HttpError(400, 'bad_input', 'เพิ่มได้ครั้งละ 1-500 สิทธิ์/บัญชี');
  for (const [i, it] of items.entries()) {
    if (!it.phone || (passwordRequired && !it.password) || it.countryCode.length > 16 || it.phone.length > 500 || it.password.length > 100)
      throw new HttpError(400, 'bad_input', `บรรทัดที่ ${i + 1}: ${passwordRequired ? 'กรอกเบอร์และรหัสให้ครบ' : 'กรอกเบอร์หรือลิงก์ให้ครบ'} (รหัสประเทศไม่เกิน 16 ตัว ข้อมูลไม่เกิน 500 ตัว รหัสไม่เกิน 100 ตัว)`);
  }

  const stmts = [];
  for (const [idx, it] of items.entries()) {
    stmts.push(
      db
        .prepare(`INSERT INTO accounts (id, package_id, country_code, phone, password_enc, status, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 'available', ?6, ?6)`)
        .bind(crypto.randomUUID(), pkg.id, it.countryCode, it.phone, await encryptSecret(ctx.env.ACCOUNT_ENC_KEY, it.password), now + idx),
    );
  }
  for (let i = 0; i < stmts.length; i += 100) {
    await db.batch(stmts.slice(i, i + 100));
  }
  return { added: items.length, skipped: 0 };
}

export async function getAccountPassword(ctx: Ctx, id: string) {
  const row = await ctx.env.DB.prepare('SELECT phone, password_enc FROM accounts WHERE id = ?')
    .bind(id)
    .first<{ phone: string; password_enc: string }>();
  if (!row) throw new HttpError(404, 'not_found', 'ไม่พบบัญชี');
  return { phone: row.phone, password: await decryptSecret(ctx.env.ACCOUNT_ENC_KEY, row.password_enc) };
}

export async function updateAccount(ctx: Ctx, id: string, body: any) {
  const db = ctx.env.DB;
  const cur = await db
    .prepare('SELECT id, package_id, country_code, phone, status FROM accounts WHERE id = ?')
    .bind(id)
    .first<{ id: string; package_id: string; country_code: string; phone: string; status: string }>();
  if (!cur) throw new HttpError(404, 'not_found', 'ไม่พบบัญชี');
  if (cur.status !== 'available' && cur.status !== 'disabled') {
    throw new HttpError(409, 'conflict', 'แก้ไขได้เฉพาะบัญชีที่ยังไม่ถูกจองหรือขาย');
  }

  let nextCountryCode = cur.country_code ?? '';
  if (body?.countryCode !== undefined) {
    const cc = clean(body.countryCode, 16);
    if (cc.length > 16) throw new HttpError(400, 'bad_country_code', 'รหัสประเทศต้องไม่เกิน 16 ตัวอักษร');
    nextCountryCode = cc;
  }

  let nextPhone = cur.phone;
  if (body?.phone !== undefined) {
    const p = clean(body.phone, 500);
    if (!p || p.length > 500) throw new HttpError(400, 'bad_phone', 'เบอร์โทรหรือข้อมูลต้องยาว 1–500 ตัวอักษร');
    nextPhone = p;
  }

  let nextStatus = cur.status;
  if (body?.status !== undefined) {
    if (body.status !== 'available' && body.status !== 'disabled') {
      throw new HttpError(400, 'bad_status', 'สถานะไม่ถูกต้อง');
    }
    nextStatus = body.status;
  }

  const now = ctx.now();
  if (typeof body?.password === 'string' && body.password.trim()) {
    const pw = clean(body.password, 100);
    if (pw.length > 100) throw new HttpError(400, 'bad_password', 'รหัสผ่านต้องไม่เกิน 100 ตัวอักษร');
    const enc = await encryptSecret(ctx.env.ACCOUNT_ENC_KEY, pw);
    const r = await db
      .prepare(`UPDATE accounts SET country_code = ?2, phone = ?3, password_enc = ?4, status = ?5, updated_at = ?6 WHERE id = ?1 AND status IN ('available','disabled')`)
      .bind(id, nextCountryCode, nextPhone, enc, nextStatus, now)
      .run();
    if (!r.meta.changes) throw new HttpError(409, 'conflict', 'แก้ไขบัญชีไม่ได้');
  } else {
    const r = await db
      .prepare(`UPDATE accounts SET country_code = ?2, phone = ?3, status = ?4, updated_at = ?5 WHERE id = ?1 AND status IN ('available','disabled')`)
      .bind(id, nextCountryCode, nextPhone, nextStatus, now)
      .run();
    if (!r.meta.changes) throw new HttpError(409, 'conflict', 'แก้ไขบัญชีไม่ได้');
  }
}

export async function setAccountStatus(ctx: Ctx, id: string, status: unknown) {
  return updateAccount(ctx, id, { status });
}

export async function deleteAccount(ctx: Ctx, id: string) {
  const r = await ctx.env.DB.prepare(`DELETE FROM accounts WHERE id = ?1 AND status IN ('available', 'disabled')`).bind(id).run();
  if (!r.meta.changes) throw new HttpError(409, 'conflict', 'ลบไม่ได้ (ลบได้เฉพาะบัญชีที่ยังไม่ถูกจองหรือขาย)');
}

export async function setPrice(ctx: Ctx, id: string, body: any) {
  const db = ctx.env.DB;
  const cur = await db
    .prepare('SELECT id, app_id, days, price_thb, is_active FROM packages WHERE id = ?')
    .bind(id)
    .first<{ id: string; app_id: string; days: number; price_thb: number; is_active: number }>();
  if (!cur) throw new HttpError(404, 'bad_package', 'ไม่พบแพ็กเกจ');

  const price = body?.price !== undefined ? Math.round(Number(body.price)) : cur.price_thb;
  if (!Number.isFinite(price) || price < 1 || price > 100_000) throw new HttpError(400, 'bad_price', 'ราคาต้องมากกว่า 0');
  const active = body?.active === undefined ? cur.is_active : body.active ? 1 : 0;

  let nextDays = cur.days;
  if (body?.days !== undefined && Math.round(Number(body.days)) !== cur.days) {
    const d = Math.round(Number(body.days));
    if (!Number.isFinite(d) || d < 1 || d > 3650) throw new HttpError(400, 'bad_days', 'จำนวนวันต้องอยู่ระหว่าง 1–3,650 วัน');
    const hasOrd = await db.prepare('SELECT 1 FROM orders WHERE package_id = ?1 OR items_json LIKE ?2 LIMIT 1').bind(id, `%"${id}"%`).first();
    if (hasOrd) throw new HttpError(409, 'days_locked', 'แพ็กเกจนี้เคยมีออเดอร์แล้ว ไม่สามารถเปลี่ยนจำนวนวันได้ (สร้างแพ็กเกจใหม่แทน)');
    const dup = await db.prepare('SELECT 1 FROM packages WHERE app_id = ?1 AND days = ?2 AND id != ?3').bind(cur.app_id, d, id).first();
    if (dup) throw new HttpError(409, 'dup_days', `แอปนี้มีแพ็กเกจ ${d} วันอยู่แล้ว`);
    nextDays = d;
  }

  await db
    .prepare('UPDATE packages SET days = ?2, price_thb = ?3, is_active = ?4, updated_at = ?5 WHERE id = ?1')
    .bind(id, nextDays, price, active, ctx.now())
    .run();
}

export async function listOrders(ctx: Ctx, status?: string, query?: string) {
  const valid: OrderStatus[] = ['pending_payment', 'delivered', 'manual_review', 'claim_open', 'claim_closed', 'rejected', 'cancelled'];
  const filter = valid.includes(status as OrderStatus) ? status : null;
  const qRaw = typeof query === 'string' ? query.trim() : '';
  const qLike = qRaw ? `%${qRaw.replace(/[%_\\]/g, '\\$&')}%` : null;
  const { results } = await ctx.env.DB.prepare(
    `SELECT o.id, o.code, o.app_id, o.days, o.price_thb, o.discount_thb, o.coupon_code, o.items_json, o.customer_line, o.status, o.review_reason,
       o.created_at, o.delivered_at, o.claim_deadline_at,
       COALESCE(
         (SELECT GROUP_CONCAT(CASE WHEN a2.country_code != '' THEN a2.country_code || ' ' || a2.phone ELSE a2.phone END, ', ')
          FROM accounts a2 WHERE a2.order_id = o.id AND a2.status IN ('sold','reserved')),
         CASE WHEN a.country_code != '' THEN a.country_code || ' ' || a.phone ELSE a.phone END
       ) AS account_phone,
       (SELECT json_group_array(json_object('id', a3.id, 'phone', CASE WHEN a3.country_code != '' THEN a3.country_code || ' ' || a3.phone ELSE a3.phone END, 'packageId', a3.package_id))
        FROM accounts a3 WHERE a3.order_id = o.id AND a3.status = 'sold') AS accounts_json,
       c.customer_reason AS claim_reason, c.admin_note AS claim_note,
       (SELECT id FROM slips s WHERE s.order_id = o.id AND s.storage_key IS NOT NULL ORDER BY s.created_at DESC LIMIT 1) AS slip_id
     FROM orders o
     LEFT JOIN accounts a ON a.id = o.account_id
     LEFT JOIN claims c ON c.order_id = o.id
     WHERE (?1 IS NULL OR o.status = ?1)
       AND (o.status != 'cancelled' OR ?1 = 'cancelled')
       AND (
         ?2 IS NULL
         OR o.code LIKE ?2 ESCAPE '\\'
         OR o.customer_line LIKE ?2 ESCAPE '\\'
         OR COALESCE(CASE WHEN a.country_code != '' THEN a.country_code || ' ' || a.phone ELSE a.phone END, '') LIKE ?2 ESCAPE '\\'
         OR EXISTS (SELECT 1 FROM accounts ax WHERE ax.order_id = o.id AND (CASE WHEN ax.country_code != '' THEN ax.country_code || ' ' || ax.phone ELSE ax.phone END) LIKE ?2 ESCAPE '\\')
       )
     ORDER BY o.created_at DESC LIMIT 300`,
  )
    .bind(filter, qLike)
    .all();
  return results;
}

export async function rejectedSlips(ctx: Ctx) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT s.id, s.created_at, s.reason, s.amount_thb, s.storage_key IS NOT NULL AS has_image,
       o.code, o.customer_line, o.price_thb
     FROM slips s JOIN orders o ON o.id = s.order_id
     WHERE s.status = 'rejected' ORDER BY s.created_at DESC LIMIT 300`,
  ).all();
  return results;
}

async function orderById(ctx: Ctx, id: string) {
  const o = await ctx.env.DB.prepare('SELECT id, package_id, app_id, days, price_thb, coupon_code, items_json, status FROM orders WHERE id = ?')
    .bind(id)
    .first<{ id: string; package_id: string; app_id: any; days: number; price_thb: number; coupon_code: string | null; items_json: string | null; status: OrderStatus }>();
  if (!o) throw new HttpError(404, 'not_found', 'ไม่พบออเดอร์');
  return o;
}

/** ร้านตรวจสลิปเองแล้วอนุมัติ: จ่ายบัญชีใน transaction เดียวกับการเปลี่ยนสถานะ */
export async function approveOrder(ctx: Ctx, id: string) {
  const db = ctx.env.DB;
  const o = await orderById(ctx, id);
  if (o.status !== 'manual_review' && o.status !== 'pending_payment') throw new HttpError(409, 'conflict', 'ออเดอร์นี้อนุมัติไม่ได้');
  const now = ctx.now();
  await db.batch([
    db.prepare(`UPDATE slips SET status = 'passed' WHERE id = (SELECT id FROM slips WHERE order_id = ?1 AND status = 'manual_review' ORDER BY created_at DESC LIMIT 1)`).bind(o.id),
    ...allocateStatements(db, o, now, ['manual_review', 'pending_payment']),
  ]);
  const after = await orderById(ctx, id);
  if (after.status !== 'delivered') throw new HttpError(409, 'sold_out', 'ไม่มีบัญชีว่างในแพ็กเกจนี้ เติมสต็อกก่อนแล้วกดอนุมัติอีกครั้ง');
}

export async function rejectOrder(ctx: Ctx, id: string) {
  const db = ctx.env.DB;
  const o = await orderById(ctx, id);
  if (o.status !== 'manual_review' && o.status !== 'pending_payment') throw new HttpError(409, 'conflict', 'ออเดอร์นี้ปฏิเสธไม่ได้');
  const now = ctx.now();
  const stmts = [
    db.prepare(`UPDATE orders SET status = 'rejected', updated_at = ?2 WHERE id = ?1 AND status IN ('manual_review','pending_payment')`).bind(o.id, now),
    db.prepare(`UPDATE slips SET status = 'rejected', reason = COALESCE(reason, 'ร้านตรวจแล้วไม่ผ่าน') WHERE order_id = ?1 AND status = 'manual_review'`).bind(o.id),
    db.prepare(`UPDATE accounts SET status = 'available', order_id = NULL, reserved_until = NULL, updated_at = ?2 WHERE order_id = ?1 AND status = 'reserved'`).bind(o.id, now),
  ];
  if (o.coupon_code) {
    stmts.push(db.prepare(`UPDATE coupons SET used_count = MAX(0, used_count - 1) WHERE code = ?1`).bind(o.coupon_code));
  }
  const res = await db.batch(stmts);
  if (!res[0]?.meta?.changes) throw new HttpError(409, 'conflict', 'ออเดอร์นี้ถูกเปลี่ยนสถานะไปแล้ว');
}

export async function closeClaim(ctx: Ctx, id: string, adminId: string, note: unknown) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const o = await orderById(ctx, id);
  if (o.status !== 'claim_open') throw new HttpError(409, 'conflict', 'ไม่มีเคลมที่เปิดอยู่');
  await db.batch([
    db.prepare(`UPDATE claims SET status = 'closed', closed_at = ?2, closed_by = ?3, admin_note = ?4 WHERE order_id = ?1`).bind(o.id, now, adminId, typeof note === 'string' ? note.slice(0, 500) : null),
    db.prepare(`UPDATE orders SET status = 'claim_closed', updated_at = ?2 WHERE id = ?1`).bind(o.id, now),
  ]);
}
