import { appOf, type CouponPreviewDTO, type ReviewDTO } from '../../shared/catalog';
import { HttpError } from '../env';
import { decryptSecret } from '../lib/crypto';
import { testStoreAlert } from '../lib/notify';
import { checkSlipOkQuota } from '../lib/slip/verifier';
import { parseOrderItems, type Ctx, type OrderRow } from './orders';
import { listAllAppsMap } from './apps';
import { getSettings } from './settings';

const BKK_OFFSET = 7 * 3_600_000;
const DAY = 86_400_000;

interface CouponRow {
  code: string;
  type: 'fixed' | 'percent';
  value: number;
  min_order: number;
  max_uses: number;
  used_count: number;
  expires_at: number | null;
  is_active: number;
  created_at: number;
}

/** ตรวจคูปองและคำนวณส่วนลดจากฐานข้อมูลฝั่งเซิร์ฟเวอร์เท่านั้น */
export async function evaluateCoupon(
  db: D1Database,
  rawCode: unknown,
  subtotal: number,
  now: number,
): Promise<CouponPreviewDTO> {
  const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
  if (!/^[A-Z0-9_-]{2,24}$/.test(code)) {
    throw new HttpError(400, 'bad_coupon', 'รูปแบบโค้ดส่วนลดไม่ถูกต้อง');
  }
  const c = await db.prepare('SELECT * FROM coupons WHERE code = ?').bind(code).first<CouponRow>();
  if (!c || !c.is_active) throw new HttpError(404, 'bad_coupon', 'ไม่พบโค้ดส่วนลดนี้ หรือถูกปิดใช้งานแล้ว');
  if (c.expires_at && now > c.expires_at) throw new HttpError(400, 'coupon_expired', 'โค้ดส่วนลดนี้หมดอายุแล้ว');
  if (c.used_count >= c.max_uses) throw new HttpError(400, 'coupon_exhausted', 'โค้ดส่วนลดนี้ถูกใช้ครบสิทธิ์แล้ว');
  if (subtotal < c.min_order) {
    throw new HttpError(400, 'coupon_min', `โค้ดนี้ใช้ได้เมื่อมียอดสั่งซื้อตั้งแต่ ${c.min_order} บาทขึ้นไป`);
  }

  const rawDiscount = c.type === 'percent' ? Math.floor((subtotal * c.value) / 100) : c.value;
  // ยอดชำระขั้นต่ำ 1 บาท เพื่อให้โอนและตรวจสลิปได้
  const discount = Math.max(0, Math.min(rawDiscount, Math.max(0, subtotal - 1)));
  return {
    code: c.code,
    type: c.type,
    value: c.value,
    discount,
    finalPrice: subtotal - discount,
  };
}

/** ให้หน้า Checkout เช็กโค้ดส่วนลดโดยคำนวณราคาสินค้าจริงจาก DB */
export async function previewCoupon(ctx: Ctx, body: { code?: unknown; items?: unknown }) {
  const items = Array.isArray(body?.items) ? body.items : [];
  if (!items.length) throw new HttpError(400, 'bad_items', 'ยังไม่มีรายการสินค้า');

  let subtotal = 0;
  for (const raw of items) {
    const pid = typeof (raw as any)?.packageId === 'string' ? (raw as any).packageId.trim() : '';
    const qty = Math.floor(Number((raw as any)?.qty));
    if (!pid || !Number.isFinite(qty) || qty < 1 || qty > 10) {
      throw new HttpError(400, 'bad_items', 'รายการสินค้าไม่ถูกต้อง');
    }
    const pkg = await ctx.env.DB.prepare('SELECT price_thb FROM packages WHERE id = ? AND is_active = 1')
      .bind(pid)
      .first<{ price_thb: number }>();
    if (!pkg) throw new HttpError(404, 'bad_package', 'ไม่พบแพ็กเกจ');
    subtotal += pkg.price_thb * qty;
  }
  return evaluateCoupon(ctx.env.DB, body?.code, subtotal, ctx.now());
}

// ---------- Admin Coupons ----------
export async function listCoupons(ctx: Ctx) {
  const { results } = await ctx.env.DB.prepare('SELECT * FROM coupons ORDER BY created_at DESC LIMIT 100').all<CouponRow>();
  return results;
}

export async function createCoupon(ctx: Ctx, body: any) {
  const code = typeof body?.code === 'string' ? body.code.trim().toUpperCase() : '';
  if (!/^[A-Z0-9_-]{2,24}$/.test(code)) {
    throw new HttpError(400, 'bad_code', 'รหัสคูปองต้องเป็นตัวอักษรภาษาอังกฤษหรือตัวเลข 2–24 ตัว (ห้ามเว้นวรรค)');
  }
  const type = body?.type === 'percent' ? 'percent' : 'fixed';
  const value = Math.round(Number(body?.value));
  if (!Number.isFinite(value) || value < 1 || (type === 'percent' && value > 95) || value > 10_000) {
    throw new HttpError(400, 'bad_value', type === 'percent' ? 'ส่วนลดเปอร์เซ็นต์ต้องอยู่ระหว่าง 1–95%' : 'ส่วนลดต้องมากกว่า 0 บาท');
  }
  const minOrder = Math.max(0, Math.round(Number(body?.minOrder) || 0));
  const maxUses = Math.max(1, Math.min(100_000, Math.round(Number(body?.maxUses) || 50)));
  const expiresDays = Number(body?.expiresDays) || 0;
  const expiresAt = expiresDays > 0 ? ctx.now() + expiresDays * DAY : null;

  try {
    await ctx.env.DB.prepare(
      `INSERT INTO coupons (code, type, value, min_order, max_uses, used_count, expires_at, is_active, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, 1, ?7)`,
    )
      .bind(code, type, value, minOrder, maxUses, expiresAt, ctx.now())
      .run();
  } catch (e) {
    if (String(e).includes('UNIQUE')) throw new HttpError(409, 'dup_coupon', 'มีโค้ดส่วนลดนี้อยู่แล้ว');
    throw e;
  }
  return { code };
}

export async function toggleCoupon(ctx: Ctx, code: string, active: boolean) {
  const r = await ctx.env.DB.prepare('UPDATE coupons SET is_active = ?2 WHERE code = ?1')
    .bind(code.toUpperCase(), active ? 1 : 0)
    .run();
  if (!r.meta.changes) throw new HttpError(404, 'not_found', 'ไม่พบโค้ดส่วนลด');
}

export async function deleteCoupon(ctx: Ctx, code: string) {
  const r = await ctx.env.DB.prepare('DELETE FROM coupons WHERE code = ?1').bind(code.toUpperCase()).run();
  if (!r.meta.changes) throw new HttpError(404, 'not_found', 'ไม่พบโค้ดส่วนลด');
}

// ---------- Verified Buyer Reviews ----------
export async function listPublicReviews(ctx: Ctx) {
  const [rows, agg] = await ctx.env.DB.batch<any>([
    ctx.env.DB.prepare(
      `SELECT id, customer_name, rating, comment, package_label, created_at
       FROM reviews WHERE is_visible = 1 ORDER BY created_at DESC LIMIT 12`,
    ),
    ctx.env.DB.prepare(`SELECT COUNT(*) AS count, COALESCE(AVG(rating), 0) AS avg FROM reviews WHERE is_visible = 1`),
  ]);
  const reviews: ReviewDTO[] = (rows.results ?? []).map((r: any) => ({
    id: r.id,
    customerName: r.customer_name,
    rating: r.rating,
    comment: r.comment,
    packageLabel: r.package_label,
    createdAt: r.created_at,
  }));
  const stat = agg.results?.[0] ?? { count: 0, avg: 0 };
  return {
    reviews,
    count: Number(stat.count ?? 0),
    avg: Number(stat.avg ?? 0),
  };
}

export async function submitReview(ctx: Ctx, token: string, body: any) {
  if (!/^[0-9a-f]{64}$/.test(token)) throw new HttpError(404, 'not_found', 'ไม่พบออเดอร์');
  const o = await ctx.env.DB.prepare('SELECT * FROM orders WHERE access_token = ?').bind(token).first<OrderRow>();
  if (!o) throw new HttpError(404, 'not_found', 'ไม่พบออเดอร์');
  if (!['delivered', 'claim_open', 'claim_closed'].includes(o.status)) {
    throw new HttpError(409, 'not_paid', 'รีวิวได้เฉพาะออเดอร์ที่ชำระเงินสำเร็จแล้วเท่านั้น');
  }
  const rating = Math.round(Number(body?.rating));
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    throw new HttpError(400, 'bad_rating', 'กรุณาให้คะแนน 1–5 ดาว');
  }
  const comment = typeof body?.comment === 'string' ? body.comment.trim().slice(0, 280) : '';
  if (!comment) throw new HttpError(400, 'bad_comment', 'กรุณาพิมพ์ข้อความรีวิวสั้นๆ');

  // ปิดบังชื่อลูกค้าบางส่วนเพื่อความเป็นส่วนตัวหากลูกค้าไม่ได้ระบุชื่อแสดงผลเอง
  const rawName = typeof body?.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 30) : o.customer_line;
  const maskedName = rawName.length > 3 ? rawName.slice(0, 2) + '***' + rawName.slice(-1) : rawName;
  const items = parseOrderItems(o);
  const appsMap = await listAllAppsMap(ctx.env.DB);
  const label = items
    .map((it) => `${appsMap.get(it.appId)?.short ?? appOf(it.appId).short} ${it.days === 365 ? '1 ปี' : it.days + ' วัน'}`)
    .slice(0, 2)
    .join(' + ');

  try {
    await ctx.env.DB.prepare(
      `INSERT INTO reviews (id, order_id, customer_name, rating, comment, package_label, is_visible, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7)`,
    )
      .bind(crypto.randomUUID(), o.id, maskedName, rating, comment, label, ctx.now())
      .run();
  } catch (e) {
    if (String(e).includes('UNIQUE')) throw new HttpError(409, 'already_reviewed', 'ออเดอร์นี้ส่งรีวิวไปแล้ว');
    throw e;
  }
  return { ok: true };
}

export async function listAdminReviews(ctx: Ctx) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT r.*, o.code AS order_code FROM reviews r LEFT JOIN orders o ON o.id = r.order_id ORDER BY r.created_at DESC LIMIT 200`,
  ).all();
  return results;
}

export async function toggleReview(ctx: Ctx, id: string, visible: boolean) {
  const r = await ctx.env.DB.prepare('UPDATE reviews SET is_visible = ?2 WHERE id = ?1').bind(id, visible ? 1 : 0).run();
  if (!r.meta.changes) throw new HttpError(404, 'not_found', 'ไม่พบรีวิว');
}

export async function deleteReview(ctx: Ctx, id: string) {
  const r = await ctx.env.DB.prepare('DELETE FROM reviews WHERE id = ?1').bind(id).run();
  if (!r.meta.changes) throw new HttpError(404, 'not_found', 'ไม่พบรีวิว');
}

// ---------- 1-Click Claim Replacement Account ----------
/** กดส่งบัญชีใหม่ทดแทนให้ออเดอร์ที่ขอเคลมใน 1 คลิก (รองรับทั้งออเดอร์เดี่ยวและตะกร้าหลายบัญชี) */
export async function replaceClaimAccount(ctx: Ctx, orderId: string, adminId: string, targetAccountId?: unknown) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const o = await db
    .prepare('SELECT id, package_id, account_id, status FROM orders WHERE id = ?')
    .bind(orderId)
    .first<{ id: string; package_id: string; account_id: string | null; status: string }>();
  if (!o) throw new HttpError(404, 'not_found', 'ไม่พบออเดอร์');
  if (o.status !== 'claim_open') throw new HttpError(409, 'conflict', 'ออเดอร์นี้ไม่ได้อยู่ในสถานะขอเคลม');

  const soldRows = await db
    .prepare(`SELECT id, package_id, phone FROM accounts WHERE order_id = ?1 AND status = 'sold' ORDER BY created_at`)
    .bind(o.id)
    .all<{ id: string; package_id: string; phone: string }>();
  const soldList = soldRows.results ?? [];

  let targetAcc: { id: string; package_id: string; phone: string } | undefined;
  const reqAccId = typeof targetAccountId === 'string' ? targetAccountId.trim() : '';
  if (reqAccId) {
    targetAcc = soldList.find((a) => a.id === reqAccId);
    if (!targetAcc) throw new HttpError(404, 'not_found', 'ไม่พบบัญชีที่เลือกในออเดอร์นี้');
  } else if (soldList.length > 0) {
    targetAcc = soldList.find((a) => a.id === o.account_id) ?? soldList[0];
  } else if (o.account_id) {
    const fallback = await db
      .prepare('SELECT id, package_id, phone FROM accounts WHERE id = ?')
      .bind(o.account_id)
      .first<{ id: string; package_id: string; phone: string }>();
    if (fallback) targetAcc = fallback;
  }

  const targetPkgId = targetAcc?.package_id ?? o.package_id;

  // หาบัญชีว่างใหม่ในแพ็กเกจของบัญชีที่ต้องการเคลม (เลือกเบอร์อื่นก่อนหากมี เพื่อเลี่ยงส่งบัญชีหารใบเดิมซ้ำตอนเคลม)
  const nextAcc = await db
    .prepare(
      `UPDATE accounts SET status = 'sold', sold_at = ?3, order_id = ?1, reserved_until = NULL, updated_at = ?3
       WHERE id = (SELECT id FROM accounts WHERE package_id = ?2
                     AND (status = 'available' OR (status = 'reserved' AND reserved_until < ?3))
                   ORDER BY (LOWER(phone) = LOWER(?4)) ASC, created_at LIMIT 1)
       RETURNING id, phone`,
    )
    .bind(o.id, targetPkgId, now, targetAcc?.phone ?? '')
    .first<{ id: string; phone: string }>();

  if (!nextAcc) {
    throw new HttpError(409, 'sold_out', 'ไม่มีบัญชีว่างในแพ็กเกจนี้สำหรับส่งทดแทน กรุณาเติมสต็อกก่อน');
  }

  const note = soldList.length > 1 && targetAcc
    ? `ส่งบัญชีทดแทน (${targetAcc.phone} → ${nextAcc.phone}) ให้แล้ว`
    : 'ส่งบัญชีทดแทนให้แล้ว';

  const stmts = [];
  if (targetAcc) {
    stmts.push(
      db
        .prepare(`UPDATE accounts SET status = 'disabled', order_id = NULL, updated_at = ?2 WHERE id = ?1`)
        .bind(targetAcc.id, now),
    );
  }
  stmts.push(
    db
      .prepare(
        `UPDATE orders SET
           account_id = (SELECT id FROM accounts WHERE order_id = ?1 AND status = 'sold' ORDER BY created_at LIMIT 1),
           status = 'claim_closed',
           updated_at = ?2
         WHERE id = ?1`,
      )
      .bind(o.id, now),
    db
      .prepare(`UPDATE claims SET status = 'closed', closed_at = ?2, closed_by = ?3, admin_note = ?4 WHERE order_id = ?1`)
      .bind(o.id, now, adminId, note),
  );
  await db.batch(stmts);
  return { ok: true, newPhone: nextAcc.phone, replacedPhone: targetAcc?.phone ?? null };
}

// ---------- Sales Analytics (7-Day Chart + Top Packages) & CSV Export ----------
export async function analytics(ctx: Ctx) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const sold = `('delivered','claim_open','claim_closed')`;
  const todayStart = Math.floor((now + BKK_OFFSET) / DAY) * DAY - BKK_OFFSET;
  const sevenDaysAgo = todayStart - 6 * DAY;
  const thirtyDaysAgo = todayStart - 29 * DAY;

  const [recentOrders, monthAgg, soldOrders] = await db.batch<any>([
    db
      .prepare(`SELECT delivered_at, price_thb FROM orders WHERE delivered_at >= ?1 AND status IN ${sold}`)
      .bind(sevenDaysAgo),
    db
      .prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(price_thb), 0) AS revenue, COALESCE(SUM(discount_thb), 0) AS discount FROM orders WHERE delivered_at >= ?1 AND status IN ${sold}`)
      .bind(thirtyDaysAgo),
    db
      .prepare(
        `SELECT package_id, app_id, days, price_thb, items_json
         FROM orders WHERE status IN ${sold} ORDER BY created_at DESC LIMIT 5000`,
      ),
  ]);

  // จัดกลุ่มยอดขาย 7 วันล่าสุดตามวันเวลาไทย
  const days: { label: string; revenue: number; orders: number }[] = [];
  for (let i = 0; i < 7; i++) {
    const start = sevenDaysAgo + i * DAY;
    const end = start + DAY;
    const dt = new Date(start + BKK_OFFSET);
    const label = `${dt.getUTCDate()}/${dt.getUTCMonth() + 1}`;
    let revenue = 0;
    let orders = 0;
    for (const r of recentOrders.results ?? []) {
      if (r.delivered_at >= start && r.delivered_at < end) {
        revenue += Number(r.price_thb || 0);
        orders++;
      }
    }
    days.push({ label, revenue, orders });
  }

  // แจกแจงแพ็กเกจขายดีโดยรองรับออเดอร์ตะกร้าหลายรายการ (เฉลี่ยยอดสุทธิหลังหักคูปองตามสัดส่วนราคาจริง)
  const appsMap = await listAllAppsMap(db);
  const pkgStats = new Map<string, { name: string; orders: number; revenue: number }>();
  for (const r of soldOrders.results ?? []) {
    const items = parseOrderItems(r);
    const gross = items.reduce((s, it) => s + it.unitPrice * it.qty, 0);
    const netTotal = Number(r.price_thb || 0);
    let allocated = 0;
    items.forEach((it, idx) => {
      const key = `${it.appId}:${it.days}`;
      const appShort = appsMap.get(it.appId)?.short ?? appOf(it.appId).short;
      const name = `${appShort} ${it.days === 365 ? '1 ปี' : it.days + ' วัน'}`;
      const share =
        idx === items.length - 1
          ? Math.max(0, netTotal - allocated)
          : gross > 0
            ? Math.round((netTotal * (it.unitPrice * it.qty)) / gross)
            : 0;
      allocated += share;
      const cur = pkgStats.get(key) ?? { name, orders: 0, revenue: 0 };
      cur.orders += it.qty;
      cur.revenue += share;
      pkgStats.set(key, cur);
    });
  }
  const topPackages = [...pkgStats.values()]
    .sort((a, b) => b.orders - a.orders || b.revenue - a.revenue)
    .slice(0, 5);

  const m = monthAgg.results?.[0] ?? { orders: 0, revenue: 0, discount: 0 };
  return {
    days,
    last30Days: {
      orders: Number(m.orders ?? 0),
      revenue: Number(m.revenue ?? 0),
      discount: Number(m.discount ?? 0),
    },
    topPackages,
  };
}

// ป้องกัน CSV Formula Injection (Excel/Sheets) เมื่อเซลล์ขึ้นต้นด้วย =, +, -, @, Tab, CR
const csvCell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};

export async function exportOrdersCsv(ctx: Ctx) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT code, created_at, customer_line, app_id, days, items_json, price_thb, discount_thb, coupon_code, status
     FROM orders WHERE status != 'cancelled' ORDER BY created_at DESC LIMIT 2000`,
  ).all<any>();

  const appsMap = await listAllAppsMap(ctx.env.DB);
  const header = ['เลขที่ออเดอร์', 'วันเวลา', 'ลูกค้า (LINE)', 'แพ็กเกจ', 'ส่วนลด (บาท)', 'โค้ดส่วนลด', 'ยอดชำระสุทธิ (บาท)', 'สถานะ'];
  const lines = [header.map(csvCell).join(',')];

  for (const o of results) {
    const dt = new Date(o.created_at + BKK_OFFSET).toISOString().replace('T', ' ').slice(0, 19);
    const items = parseOrderItems(o);
    const pkgText = items
      .map((it) => `${appsMap.get(it.appId)?.short ?? appOf(it.appId).short} ${it.days === 365 ? '1 ปี' : it.days + ' วัน'} x${it.qty}`)
      .join(' + ');
    lines.push(
      [o.code, dt, o.customer_line, pkgText, o.discount_thb ?? 0, o.coupon_code ?? '', o.price_thb, o.status]
        .map(csvCell)
        .join(','),
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}

// ---------- Audit Logs & Test Notification ----------
export async function logAudit(
  ctx: Ctx,
  adminEmail: string,
  action: string,
  target?: string,
  detail?: string,
) {
  try {
    await ctx.env.DB.prepare(
      `INSERT INTO audit_logs (id, admin_email, action, target, detail, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
    )
      .bind(crypto.randomUUID(), adminEmail, action, target ?? null, detail ? detail.slice(0, 240) : null, ctx.now())
      .run();
  } catch {
    // ไม่ให้การบันทึกประวัติขัดขวางงานหลัก
  }
}

export async function listAuditLogs(ctx: Ctx) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT id, admin_email, action, target, detail, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 120`,
  ).all();
  return results;
}

export async function testNotification(ctx: Ctx) {
  const settings = await getSettings(ctx.env.DB);
  const res = await testStoreAlert(ctx.env.ACCOUNT_ENC_KEY, settings.notify);
  if (!res.sent.length && !res.errors.length) {
    throw new HttpError(400, 'no_notify', 'ยังไม่ได้ตั้งค่า Discord Webhook หรือ Telegram Bot');
  }
  if (!res.sent.length && res.errors.length) {
    throw new HttpError(502, 'notify_failed', res.errors.join(' / '));
  }
  return res;
}

export async function testSlipOkConnection(ctx: Ctx) {
  const s = await getSettings(ctx.env.DB);
  const apiKey = s.slipApi.apiKeyEnc
    ? await decryptSecret(ctx.env.ACCOUNT_ENC_KEY, s.slipApi.apiKeyEnc)
    : ctx.env.SLIP_API_KEY || '';
  if (!apiKey) {
    throw new HttpError(400, 'no_key', 'ยังไม่ได้บันทึก API Key กรุณาวาง API Key แล้วกดบันทึกก่อน');
  }
  try {
    return await checkSlipOkQuota(apiKey, s.slipApi.branchId || '');
  } catch (e: any) {
    throw new HttpError(400, 'slipok_error', e?.message || 'เชื่อมต่อ SlipOK ไม่สำเร็จ');
  }
}
