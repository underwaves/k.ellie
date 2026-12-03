import {
  CHECKS,
  CLAIM_MS,
  appOf,
  type AppId,
  type DeliveredAccountDTO,
  type OrderItemDTO,
  type OrderStatus,
  type OrderView,
  type SlipResultDTO,
} from '../../shared/catalog';
import { HttpError, type Env } from '../env';
import { decryptSecret, randomCode, randomToken } from '../lib/crypto';
import { readImage } from '../lib/files';
import { sendStoreAlert } from '../lib/notify';
import { rateLimit } from '../lib/ratelimit';
import { receiverMatches, resolveVerifier, type SlipVerifier } from '../lib/slip/verifier';
import { evaluateCoupon } from './extras';
import { listAllAppsMap } from './apps';
import { getSettings } from './settings';

export interface Ctx {
  env: Env;
  now: () => number;
  verifier: SlipVerifier;
  customVerifier?: boolean;
  waitUntil?: (promise: Promise<unknown>) => void;
}

async function dispatchAlert(
  ctx: Ctx,
  encKey: string,
  cfg: Parameters<typeof sendStoreAlert>[1],
  message: string,
) {
  const p = sendStoreAlert(encKey, cfg, message);
  if (ctx.waitUntil) ctx.waitUntil(p);
  else await p;
}

const DAY = 86_400_000;
/** ยอมให้นาฬิกาธนาคารกับเซิร์ฟเวอร์ต่างกันได้ */
const CLOCK_SKEW_MS = 2 * 60_000;
/** เมื่อเข้าคิวร้านตรวจเอง ยืดเวลาจองบัญชีไว้ให้ลูกค้าที่โอนแล้ว */
const MANUAL_HOLD_MS = 7 * DAY;

export const reserveMs = (env: Env) => Math.max(5, Number(env.RESERVE_MINUTES) || 15) * 60_000;
export const retentionMs = (env: Env) => Math.max(1, Number(env.SLIP_RETENTION_DAYS) || 30) * DAY;

export interface OrderRow {
  id: string;
  code: string;
  access_token: string;
  package_id: string;
  app_id: AppId;
  days: number;
  price_thb: number;
  discount_thb: number;
  coupon_code: string | null;
  items_json: string | null;
  customer_line: string;
  status: OrderStatus;
  review_reason: string | null;
  account_id: string | null;
  reserved_until: number;
  delivered_at: number | null;
  claim_deadline_at: number | null;
  revealed_at: number | null;
  created_at: number;
}

const DELIVERED: OrderStatus[] = ['delivered', 'claim_open', 'claim_closed'];

export function parseOrderItems(o: {
  package_id: string;
  app_id: AppId;
  days: number;
  price_thb: number;
  items_json?: string | null;
}): OrderItemDTO[] {
  if (o.items_json) {
    try {
      const parsed = JSON.parse(o.items_json);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {}
  }
  return [{ packageId: o.package_id, appId: o.app_id, days: o.days, qty: 1, unitPrice: o.price_thb }];
}

async function orderByToken(db: D1Database, token: string): Promise<OrderRow> {
  if (!/^[0-9a-f]{64}$/.test(token)) throw new HttpError(404, 'not_found', 'ไม่พบออเดอร์');
  const o = await db.prepare('SELECT * FROM orders WHERE access_token = ?').bind(token).first<OrderRow>();
  if (!o) throw new HttpError(404, 'not_found', 'ไม่พบออเดอร์');
  return o;
}

async function accountsOf(ctx: Ctx, o: OrderRow): Promise<DeliveredAccountDTO[] | null> {
  if (!DELIVERED.includes(o.status)) return null;
  const { results } = await ctx.env.DB.prepare(
    `SELECT a.package_id, p.app_id, p.days, a.country_code, a.phone, a.password_enc
     FROM accounts a JOIN packages p ON p.id = a.package_id
     WHERE a.order_id = ?1 AND a.status = 'sold'
     ORDER BY p.sort_order, a.created_at`,
  )
    .bind(o.id)
    .all<{ package_id: string; app_id: AppId; days: number; country_code: string; phone: string; password_enc: string }>();

  if (!results.length && o.account_id) {
    const single = await ctx.env.DB.prepare('SELECT country_code, phone, password_enc FROM accounts WHERE id = ?')
      .bind(o.account_id)
      .first<{ country_code: string; phone: string; password_enc: string }>();
    if (!single) return null;
    return [
      {
        packageId: o.package_id,
        appId: o.app_id,
        days: o.days,
        ...(single.country_code ? { countryCode: single.country_code } : {}),
        phone: single.phone,
        password: await decryptSecret(ctx.env.ACCOUNT_ENC_KEY, single.password_enc),
        expiresAt: o.delivered_at ? o.delivered_at + o.days * DAY : null,
      },
    ];
  }
  if (!results.length) return null;

  const out: DeliveredAccountDTO[] = [];
  for (const r of results) {
    out.push({
      packageId: r.package_id,
      appId: r.app_id,
      days: r.days,
      ...(r.country_code ? { countryCode: r.country_code } : {}),
      phone: r.phone,
      password: await decryptSecret(ctx.env.ACCOUNT_ENC_KEY, r.password_enc),
      expiresAt: o.delivered_at ? o.delivered_at + r.days * DAY : null,
    });
  }
  return out;
}

export async function toView(ctx: Ctx, o: OrderRow, withCreds = !!o.revealed_at): Promise<OrderView> {
  // เบอร์และรหัสส่งให้เบราว์เซอร์หลังตรวจสลิปผ่านและเปิดดูแล้วเท่านั้น
  const accounts = withCreds ? await accountsOf(ctx, o) : null;
  const rev = DELIVERED.includes(o.status)
    ? await ctx.env.DB.prepare('SELECT 1 FROM reviews WHERE order_id = ?').bind(o.id).first()
    : null;
  const cl =
    o.status === 'claim_open' || o.status === 'claim_closed'
      ? await ctx.env.DB.prepare('SELECT customer_reason, admin_note FROM claims WHERE order_id = ?')
          .bind(o.id)
          .first<{ customer_reason: string | null; admin_note: string | null }>()
      : null;
  return {
    code: o.code,
    token: o.access_token,
    appId: o.app_id,
    days: o.days,
    price: o.price_thb,
    discount: o.discount_thb ?? 0,
    couponCode: o.coupon_code ?? null,
    items: parseOrderItems(o),
    status: o.status,
    createdAt: o.created_at,
    reservedUntil: o.reserved_until,
    deliveredAt: o.delivered_at,
    claimDeadlineAt: o.claim_deadline_at,
    expiresAt: o.delivered_at ? o.delivered_at + o.days * DAY : null,
    revealed: !!o.revealed_at,
    reviewed: !!rev,
    claimReason: cl?.customer_reason ?? null,
    claimNote: cl?.admin_note ?? null,
    credentials: accounts && accounts[0] ? { phone: accounts[0].phone, password: accounts[0].password } : null,
    accounts,
    serverNow: ctx.now(),
  };
}

export async function listPackages(ctx: Ctx) {
  const now = ctx.now();
  const { results } = await ctx.env.DB.prepare(
    `SELECT p.id, p.app_id, p.days, p.price_thb,
       (SELECT COUNT(*) FROM accounts a WHERE a.package_id = p.id
          AND (a.status = 'available' OR (a.status = 'reserved' AND a.reserved_until < ?1))) AS available
     FROM packages p
     LEFT JOIN apps ap ON ap.id = p.app_id
     WHERE p.is_active = 1 AND COALESCE(ap.is_active, 1) = 1
     ORDER BY COALESCE(ap.sort_order, 99), p.days, p.sort_order`,
  )
    .bind(now)
    .all<{ id: string; app_id: AppId; days: number; price_thb: number; available: number }>();
  return results.map((r) => ({ id: r.id, appId: r.app_id, days: r.days, price: r.price_thb, available: r.available }));
}

/** สร้างออเดอร์ (รองรับทั้งแพ็กเกจเดียวและตะกร้าหลายรายการ + คูปองส่วนลด) และจองบัญชีแบบ atomic */
export async function createOrder(
  ctx: Ctx,
  input: { packageId?: unknown; items?: unknown; line?: unknown; agree?: unknown; couponCode?: unknown },
) {
  const db = ctx.env.DB;
  const settings = await getSettings(db);
  if (!settings.store.isOpen) {
    throw new HttpError(503, 'store_closed', settings.store.closedMessage || 'ร้านปิดรับออเดอร์ชั่วคราว กรุณาลองใหม่ภายหลัง');
  }

  const line = typeof input.line === 'string' ? input.line.trim() : '';
  if (!line || line.length > 40) throw new HttpError(400, 'bad_line', 'กรอกชื่อ LINE (ไม่เกิน 40 ตัวอักษร)');
  if (input.agree !== true) throw new HttpError(400, 'no_agree', 'ต้องยอมรับกฎของร้านก่อน');

  // รวมรายการสินค้าที่ขอซื้อ (ไม่เชื่อราคาจากเบราว์เซอร์)
  const wanted = new Map<string, number>();
  if (Array.isArray(input.items) && input.items.length > 0) {
    for (const raw of input.items) {
      const pid = typeof (raw as any)?.packageId === 'string' ? (raw as any).packageId.trim() : '';
      const qty = Math.floor(Number((raw as any)?.qty));
      if (!pid || !Number.isFinite(qty) || qty < 1 || qty > 10) {
        throw new HttpError(400, 'bad_items', 'รายการในตะกร้าไม่ถูกต้อง (สั่งได้รายการละ 1–10 ชิ้น)');
      }
      wanted.set(pid, (wanted.get(pid) ?? 0) + qty);
    }
  } else if (typeof input.packageId === 'string' && input.packageId.trim()) {
    wanted.set(input.packageId.trim(), 1);
  } else {
    throw new HttpError(400, 'bad_package', 'กรุณาเลือกแพ็กเกจก่อนสั่งซื้อ');
  }

  let totalQty = 0;
  for (const q of wanted.values()) totalQty += q;
  if (totalQty < 1 || totalQty > 15) {
    throw new HttpError(400, 'bad_items', 'สั่งซื้อได้ไม่เกิน 15 บัญชีต่อออเดอร์');
  }

  // อ่านราคาจริงจากฐานข้อมูลทุกแพ็กเกจ
  const items: OrderItemDTO[] = [];
  let totalPrice = 0;
  for (const [pid, qty] of wanted.entries()) {
    const pkg = await db
      .prepare(
        `SELECT p.id, p.app_id, p.days, p.price_thb
         FROM packages p LEFT JOIN apps ap ON ap.id = p.app_id
         WHERE p.id = ? AND p.is_active = 1 AND COALESCE(ap.is_active, 1) = 1`,
      )
      .bind(pid)
      .first<{ id: string; app_id: AppId; days: number; price_thb: number }>();
    if (!pkg) throw new HttpError(404, 'bad_package', 'ไม่พบแพ็กเกจ');
    items.push({ packageId: pkg.id, appId: pkg.app_id, days: pkg.days, qty, unitPrice: pkg.price_thb });
    totalPrice += pkg.price_thb * qty;
  }

  const now = ctx.now();
  const id = crypto.randomUUID();
  const until = now + reserveMs(ctx.env);

  // ตรวจและจองสิทธิ์โค้ดส่วนลดแบบ atomic
  let appliedCoupon: string | null = null;
  let discount = 0;
  let finalPrice = totalPrice;
  if (typeof input.couponCode === 'string' && input.couponCode.trim()) {
    const ev = await evaluateCoupon(db, input.couponCode, totalPrice, now);
    const cRes = await db
      .prepare(`UPDATE coupons SET used_count = used_count + 1 WHERE code = ?1 AND is_active = 1 AND used_count < max_uses`)
      .bind(ev.code)
      .run();
    if (!cRes.meta.changes) throw new HttpError(400, 'coupon_exhausted', 'โค้ดส่วนลดนี้ถูกใช้ครบสิทธิ์แล้ว');
    appliedCoupon = ev.code;
    discount = ev.discount;
    finalPrice = ev.finalPrice;
  }

  const rollback = async () => {
    await db
      .prepare(`UPDATE accounts SET status = 'available', order_id = NULL, reserved_until = NULL WHERE order_id = ?1 AND status = 'reserved'`)
      .bind(id)
      .run();
    if (appliedCoupon) {
      await db
        .prepare(`UPDATE coupons SET used_count = MAX(0, used_count - 1) WHERE code = ?1`)
        .bind(appliedCoupon)
        .run();
    }
  };

  // จองบัญชีครบตามจำนวนใน transaction เดียว
  const reserveStmts = items.map((it) =>
    db
      .prepare(
        `UPDATE accounts SET status = 'reserved', order_id = ?1, reserved_until = ?2, updated_at = ?3
         WHERE id IN (
           SELECT id FROM accounts WHERE package_id = ?4
             AND (status = 'available' OR (status = 'reserved' AND reserved_until < ?3))
           ORDER BY created_at LIMIT ?5
         )
         RETURNING id`,
      )
      .bind(id, until, now, it.packageId, it.qty),
  );

  const batchRes = await db.batch<{ id: string }>(reserveStmts);
  const allReserved = items.every((it, idx) => (batchRes[idx]?.results?.length ?? 0) === it.qty);
  if (!allReserved) {
    await rollback();
    throw new HttpError(
      409,
      'sold_out',
      items.length === 1 && items[0].qty === 1
        ? 'แพ็กเกจนี้หมดพอดี ลองระยะเวลาอื่น'
        : 'บางแพ็กเกจในตะกร้ามีสต็อกไม่พอ กรุณาปรับจำนวนแล้วลองใหม่',
    );
  }

  const first = items[0];
  const token = randomToken(32);
  const itemsJson = JSON.stringify(items);

  for (let attempt = 0; ; attempt++) {
    try {
      await db
        .prepare(
          `INSERT INTO orders (id, code, access_token, package_id, app_id, days, price_thb, discount_thb, coupon_code, items_json, customer_line,
             rules_accepted_at, status, reserved_until, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'pending_payment', ?13, ?12, ?12)`,
        )
        .bind(id, 'EL-' + randomCode(6), token, first.packageId, first.appId, first.days, finalPrice, discount, appliedCoupon, itemsJson, line, now, until)
        .run();
      break;
    } catch (e) {
      if (attempt < 3 && String(e).includes('orders.code')) continue;
      await rollback();
      throw e;
    }
  }
  const o = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first<OrderRow>();
  return toView(ctx, o!);
}

export async function getOrder(ctx: Ctx, token: string) {
  return toView(ctx, await orderByToken(ctx.env.DB, token));
}

/** ค้นหาออเดอร์ย้อนหลังด้วยเลขออเดอร์ + ชื่อ LINE ที่ตรงกัน (กันกรณีลูกค้าเปิดจากเบราว์เซอร์อื่น) */
export async function lookupOrder(ctx: Ctx, codeRaw: unknown, lineRaw: unknown, ip: string) {
  const db = ctx.env.DB;
  const now = ctx.now();
  await rateLimit(db, `lookup:ip:${ip}`, 10, 15 * 60_000, now);

  const code = typeof codeRaw === 'string' ? codeRaw.trim().toUpperCase() : '';
  const line = typeof lineRaw === 'string' ? lineRaw.trim() : '';
  if (!/^EL-[A-Z0-9]{4,10}$/.test(code) || !line) {
    throw new HttpError(404, 'not_found', 'ไม่พบออเดอร์ที่ตรงกับเลขที่และชื่อ LINE นี้');
  }
  const o = await db
    .prepare(`SELECT * FROM orders WHERE UPPER(code) = ?1 AND LOWER(TRIM(customer_line)) = LOWER(?2) LIMIT 1`)
    .bind(code, line)
    .first<OrderRow>();
  if (!o) throw new HttpError(404, 'not_found', 'ไม่พบออเดอร์ที่ตรงกับเลขที่และชื่อ LINE นี้');
  return toView(ctx, o);
}

/**
 * จ่ายบัญชีทั้งหมดให้ออเดอร์ใน transaction เดียว (D1 batch)
 * ใช้บัญชีที่จองไว้ก่อน ถ้าถูกปล่อยไปแล้วให้หยิบบัญชีว่าง ถ้าไม่ครบจำนวนให้เข้าคิวร้านตรวจ
 */
export function allocateStatements(
  db: D1Database,
  o: { id: string; package_id: string; app_id?: AppId; days?: number; price_thb?: number; items_json?: string | null },
  now: number,
  fromStatuses: OrderStatus[],
) {
  const items = parseOrderItems({
    package_id: o.package_id,
    app_id: o.app_id ?? 'meitu',
    days: o.days ?? 1,
    price_thb: o.price_thb ?? 0,
    items_json: o.items_json,
  });
  const totalQty = items.reduce((s, it) => s + it.qty, 0);
  const from = fromStatuses.map((s) => `'${s}'`).join(',');

  const updates = items.map((it) =>
    db
      .prepare(
        `UPDATE accounts SET status = 'sold', sold_at = ?3, order_id = ?1, reserved_until = NULL, updated_at = ?3
         WHERE id IN (
           SELECT id FROM accounts WHERE package_id = ?2
             AND ((status = 'reserved' AND order_id = ?1) OR status = 'available'
                  OR (status = 'reserved' AND reserved_until < ?3))
           ORDER BY (order_id IS ?1) DESC, created_at
           LIMIT MAX(0, ?4 - (SELECT COUNT(*) FROM accounts WHERE order_id = ?1 AND package_id = ?2 AND status = 'sold'))
         )
           AND EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND status IN (${from}))`,
      )
      .bind(o.id, it.packageId, now, it.qty),
  );

  return [
    ...updates,
    db
      .prepare(
        `UPDATE orders SET
           account_id = (SELECT id FROM accounts WHERE order_id = ?1 AND status = 'sold' ORDER BY created_at LIMIT 1),
           status = CASE WHEN (SELECT COUNT(*) FROM accounts WHERE order_id = ?1 AND status = 'sold') >= ?4
                         THEN 'delivered' ELSE 'manual_review' END,
           review_reason = CASE WHEN (SELECT COUNT(*) FROM accounts WHERE order_id = ?1 AND status = 'sold') >= ?4
                         THEN NULL ELSE 'รับเงินแล้วแต่บัญชีหมดหรือไม่ครบจำนวน' END,
           delivered_at = CASE WHEN (SELECT COUNT(*) FROM accounts WHERE order_id = ?1 AND status = 'sold') >= ?4
                         THEN ?2 ELSE NULL END,
           claim_deadline_at = CASE WHEN (SELECT COUNT(*) FROM accounts WHERE order_id = ?1 AND status = 'sold') >= ?4
                         THEN ?3 ELSE NULL END,
           updated_at = ?2
         WHERE id = ?1 AND status IN (${from})`,
      )
      .bind(o.id, now, now + CLAIM_MS, totalQty),
  ];
}

async function holdForReview(db: D1Database, o: OrderRow, now: number, reason: string) {
  await db.batch([
    db
      .prepare(`UPDATE orders SET status = 'manual_review', review_reason = ?2, updated_at = ?3 WHERE id = ?1 AND status = 'pending_payment'`)
      .bind(o.id, reason, now),
    db
      .prepare(`UPDATE accounts SET reserved_until = ?2 WHERE order_id = ?1 AND status = 'reserved'`)
      .bind(o.id, now + MANUAL_HOLD_MS),
  ]);
}

export async function submitSlip(ctx: Ctx, token: string, file: unknown, ip: string): Promise<SlipResultDTO> {
  const db = ctx.env.DB;
  const now = ctx.now();
  const o = await orderByToken(db, token);
  await rateLimit(db, `slip:ip:${ip}`, 30, 3_600_000, now);
  await rateLimit(db, `slip:order:${o.id}`, 10, 3_600_000, now);
  if (o.status !== 'pending_payment') return { ok: DELIVERED.includes(o.status), status: 'already', order: await toView(ctx, o) };

  const img = await readImage(file);
  const settings = await getSettings(db);
  const activeVerifier = ctx.customVerifier ? ctx.verifier : await resolveVerifier(ctx.env, settings.slipApi);
  const receivers = [settings.payment.accountNumber, settings.payment.promptPay].filter(Boolean);

  const slipId = crypto.randomUUID();
  const storageKey = `slips/${o.id}/${slipId}.${img.ext}`;
  await ctx.env.SLIPS.put(storageKey, img.bytes, { httpMetadata: { contentType: img.type } });

  let result;
  try {
    result = await activeVerifier.verify({
      image: img.bytes,
      contentType: img.type,
      expectedAmount: o.price_thb,
      configuredReceiver: receivers[0] ?? '',
      now,
    });
  } catch {
    result = { kind: 'unavailable' as const, reason: 'ผู้ให้บริการตรวจสลิปไม่ตอบสนอง' };
  }

  const insertSlip = (
    status: 'passed' | 'rejected' | 'manual_review',
    reason: string | null,
    d?: { transRef?: string; amount?: number; receiverAccount?: string; transferredAt?: number },
    raw?: unknown,
  ) =>
    db
      .prepare(
        `INSERT INTO slips (id, order_id, trans_ref, amount_thb, receiver, transferred_at, storage_key, content_type,
           status, reason, provider, raw, delete_after, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`,
      )
      .bind(
        slipId,
        o.id,
        d?.transRef ?? null,
        d?.amount ?? null,
        d?.receiverAccount ?? null,
        d?.transferredAt ?? null,
        storageKey,
        img.type,
        status,
        reason,
        activeVerifier.name,
        raw === undefined ? null : JSON.stringify(raw).slice(0, 8000),
        now + retentionMs(ctx.env),
        now,
      );

  const reject = async (
    failedAt: number,
    d?: Parameters<typeof insertSlip>[2],
    raw?: unknown,
    customReason?: string,
  ): Promise<SlipResultDTO> => {
    const reason = customReason || CHECKS[failedAt][1];
    await insertSlip('rejected', reason, d, raw).run();
    return { ok: false, status: 'rejected', failedAt, reason, order: await toView(ctx, o) };
  };

  if (result.kind === 'unavailable') {
    const reviewNote = activeVerifier.name === 'manual' ? 'รอร้านตรวจสอบสลิป' : 'ตรวจสลิปอัตโนมัติไม่ได้: ' + result.reason;
    await insertSlip('manual_review', result.reason, undefined, result.raw).run();
    await holdForReview(db, o, now, reviewNote);
    await dispatchAlert(
      ctx,
      ctx.env.ACCOUNT_ENC_KEY,
      settings.notify,
      `🧾 มีสลิปรอตรวจสอบ: ${o.code} (${o.price_thb} บาท) ลูกค้า LINE: ${o.customer_line}`,
    );
    return { ok: false, status: 'manual_review', reason: result.reason, order: await getOrder(ctx, token) };
  }
  if (result.kind === 'rejected') return reject(result.failedAt, undefined, result.raw, result.reason);
  if (result.kind === 'unreadable') return reject(0, undefined, result.raw);

  const d = result.data;
  if (!d.transRef) return reject(0, d, d.raw);
  const used = await db
    .prepare(`SELECT 1 FROM slips WHERE trans_ref = ? AND status IN ('passed','manual_review')`)
    .bind(d.transRef)
    .first();
  if (used) return reject(1, { ...d, transRef: undefined }, d.raw);

  // หากผู้ให้บริการตรวจบัญชีผู้รับที่ผูกไว้ให้แล้ว (เช่น SlipOK log:true ไม่ติดรหัส 1014) ไม่ต้องบังคับเทียบซ้ำเว้นแต่เห็นเลขครบ >=4 หลักและไม่ตรง
  if (!d.receiverVerifiedByProvider) {
    if (!receivers.length) {
      await insertSlip('manual_review', 'ร้านยังไม่ได้ตั้งบัญชีรับเงิน', d, d.raw).run();
      await holdForReview(db, o, now, 'ร้านยังไม่ได้ตั้งบัญชีรับเงิน');
      return { ok: false, status: 'manual_review', order: await getOrder(ctx, token) };
    }
    if (!receiverMatches(d.receiverAccount, receivers)) return reject(2, d, d.raw);
  } else if (receivers.length && d.receiverAccount.replace(/[^0-9]/g, '').length >= 4) {
    if (!receiverMatches(d.receiverAccount, receivers)) return reject(2, d, d.raw);
  }
  if (Math.abs(d.amount - o.price_thb) > 0.001) return reject(3, d, d.raw);
  if (d.transferredAt < o.created_at - CLOCK_SKEW_MS || d.transferredAt > now + CLOCK_SKEW_MS) return reject(4, d, d.raw);

  try {
    await db.batch([insertSlip('passed', null, d, d.raw), ...allocateStatements(db, o, now, ['pending_payment'])]);
  } catch (e) {
    const msg = String(e);
    // ดัชนี unique กันสลิปซ้ำ แม้สองคำขอเข้ามาพร้อมกัน
    if (msg.includes('slips.trans_ref') || (msg.includes('UNIQUE') && msg.includes('trans_ref')))
      return reject(1, { ...d, transRef: undefined }, d.raw);
    if (msg.includes('slips.order_id') || msg.includes('UNIQUE')) {
      const cur = await orderByToken(db, token);
      return { ok: DELIVERED.includes(cur.status), status: 'already', order: await toView(ctx, cur) };
    }
    throw e;
  }
  const after = await orderByToken(db, token);
  if (after.status === 'delivered') {
    // ตรวจสต็อกคงเหลือของแพ็กเกจที่ขายออกไป เพื่อแจ้งเตือนเจ้าของร้านเมื่อใกล้หมด (<= 2)
    const soldItems = parseOrderItems(after);
    const appsMap = await listAllAppsMap(db);
    const lowNotes: string[] = [];
    for (const it of soldItems) {
      const rem = await db
        .prepare(
          `SELECT COUNT(*) AS n FROM accounts WHERE package_id = ?1
           AND (status = 'available' OR (status = 'reserved' AND reserved_until < ?2))`,
        )
        .bind(it.packageId, now)
        .first<{ n: number }>();
      const left = Number(rem?.n ?? 0);
      if (left <= 2) {
        const dText = it.days === 365 ? '1 ปี' : `${it.days} วัน`;
        const appShort = appsMap.get(it.appId)?.short ?? appOf(it.appId).short;
        lowNotes.push(`${appShort} ${dText} (${left === 0 ? 'หมดแล้ว!' : `เหลือ ${left}`})`);
      }
    }
    const lowSuffix = lowNotes.length ? `\n📦 เตือนสต็อก: ${lowNotes.join(', ')}` : '';
    await dispatchAlert(
      ctx,
      ctx.env.ACCOUNT_ENC_KEY,
      settings.notify,
      `✅ ขายสำเร็จ: ${after.code} (${after.price_thb} บาท) ลูกค้า LINE: ${after.customer_line}${lowSuffix}`,
    );
  } else {
    await dispatchAlert(
      ctx,
      ctx.env.ACCOUNT_ENC_KEY,
      settings.notify,
      `⚠️ โอนแล้วแต่สต็อกไม่พอ: ${after.code} (${after.price_thb} บาท) ลูกค้า LINE: ${after.customer_line}`,
    );
  }
  return {
    ok: after.status === 'delivered',
    status: after.status === 'delivered' ? 'passed' : 'manual_review',
    reason: after.review_reason ?? undefined,
    order: await toView(ctx, after),
  };
}

/** บันทึกว่าลูกค้าเปิดดูรหัสแล้ว และส่งเบอร์กับรหัสกลับไป */
export async function reveal(ctx: Ctx, token: string) {
  const o = await orderByToken(ctx.env.DB, token);
  if (!DELIVERED.includes(o.status)) throw new HttpError(409, 'not_paid', 'ออเดอร์นี้ยังไม่ได้ชำระเงิน');
  if (!o.revealed_at) {
    await ctx.env.DB.prepare('UPDATE orders SET revealed_at = ?2 WHERE id = ?1 AND revealed_at IS NULL').bind(o.id, ctx.now()).run();
    o.revealed_at = ctx.now();
  }
  return toView(ctx, o, true);
}

/** ลูกค้ายกเลิกออเดอร์ที่ยังไม่โอนเงิน: คืนสต็อกที่จองไว้และคืนสิทธิ์คูปองทันที */
export async function cancelOrder(ctx: Ctx, token: string) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const o = await orderByToken(db, token);
  if (o.status === 'cancelled') return toView(ctx, o);
  if (o.status !== 'pending_payment') {
    throw new HttpError(409, 'cannot_cancel', 'ยกเลิกได้เฉพาะออเดอร์ที่ยังรอชำระเงินเท่านั้น');
  }
  const stmts = [
    db.prepare(`UPDATE orders SET status = 'cancelled', updated_at = ?2 WHERE id = ?1 AND status = 'pending_payment'`).bind(o.id, now),
    db
      .prepare(`UPDATE accounts SET status = 'available', order_id = NULL, reserved_until = NULL, updated_at = ?2 WHERE order_id = ?1 AND status = 'reserved'`)
      .bind(o.id, now),
  ];
  if (o.coupon_code) {
    stmts.push(db.prepare(`UPDATE coupons SET used_count = MAX(0, used_count - 1) WHERE code = ?1`).bind(o.coupon_code));
  }
  await db.batch(stmts);
  return getOrder(ctx, token);
}

/** ขอเคลม: ตัดสินจากเวลาเซิร์ฟเวอร์ ภายใน 20 นาทีหลังได้รหัส พร้อมระบุเหตุผล */
export async function claim(ctx: Ctx, token: string, reasonRaw?: unknown) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const o = await orderByToken(db, token);
  if (o.status === 'claim_open') return toView(ctx, o);
  if (o.status !== 'delivered' || !o.claim_deadline_at) throw new HttpError(409, 'not_claimable', 'ออเดอร์นี้ขอเคลมไม่ได้');
  if (now >= o.claim_deadline_at) throw new HttpError(409, 'claim_closed', 'เลยเวลา 20 นาทีแล้ว ปิดการขอเคลม');
  const reason = typeof reasonRaw === 'string' ? reasonRaw.trim().slice(0, 240) : '';
  await db.batch([
    db
      .prepare(`INSERT OR IGNORE INTO claims (id, order_id, status, customer_reason, created_at) VALUES (?1, ?2, 'open', ?3, ?4)`)
      .bind(crypto.randomUUID(), o.id, reason || null, now),
    db.prepare(`UPDATE orders SET status = 'claim_open', updated_at = ?2 WHERE id = ?1 AND status = 'delivered'`).bind(o.id, now),
  ]);
  const settings = await getSettings(db);
  await dispatchAlert(
    ctx,
    ctx.env.ACCOUNT_ENC_KEY,
    settings.notify,
    `🆘 ลูกค้าแจ้งเคลม: ${o.code} ลูกค้า LINE: ${o.customer_line}${reason ? `\nเหตุผล: ${reason}` : ''}`,
  );
  return getOrder(ctx, token);
}

/** งานตามเวลา: ปล่อยบัญชีที่จองหมดอายุ คืนสิทธิ์คูปอง ลบสลิปที่ครบกำหนด และล้างข้อมูลชั่วคราว */
export async function housekeeping(ctx: Ctx) {
  const db = ctx.env.DB;
  const now = ctx.now();
  await db
    .prepare(`UPDATE accounts SET status = 'available', order_id = NULL, reserved_until = NULL, updated_at = ?1 WHERE status = 'reserved' AND reserved_until < ?1`)
    .bind(now)
    .run();
  // คืนสิทธิ์คูปองของออเดอร์หมดอายุที่ยังไม่โอนเงิน ก่อนยกเลิกออเดอร์
  const expired = await db
    .prepare(`SELECT id, coupon_code FROM orders WHERE status = 'pending_payment' AND reserved_until < ?1 LIMIT 200`)
    .bind(now - DAY)
    .all<{ id: string; coupon_code: string | null }>();
  if (expired.results.length) {
    const stmts = [];
    for (const ex of expired.results) {
      stmts.push(db.prepare(`UPDATE orders SET status = 'cancelled', updated_at = ?2 WHERE id = ?1 AND status = 'pending_payment'`).bind(ex.id, now));
      if (ex.coupon_code) {
        stmts.push(db.prepare(`UPDATE coupons SET used_count = MAX(0, used_count - 1) WHERE code = ?1`).bind(ex.coupon_code));
      }
    }
    await db.batch(stmts);
  }
  const { results } = await db
    .prepare(`SELECT id, storage_key FROM slips WHERE deleted_at IS NULL AND delete_after < ? LIMIT 500`)
    .bind(now)
    .all<{ id: string; storage_key: string | null }>();
  for (const s of results) {
    if (s.storage_key) await ctx.env.SLIPS.delete(s.storage_key);
    await db.prepare(`UPDATE slips SET deleted_at = ?2, storage_key = NULL WHERE id = ?1`).bind(s.id, now).run();
  }
  await db.prepare(`DELETE FROM admin_sessions WHERE expires_at < ?`).bind(now).run();
  await db.prepare(`DELETE FROM rate_limits WHERE window < ?`).bind(now - DAY).run();
  return { slipsDeleted: results.length };
}
