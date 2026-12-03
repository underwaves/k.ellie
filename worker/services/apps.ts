import type { AppDTO, CardTone } from '../../shared/catalog';
import { HttpError } from '../env';
import { readImage } from '../lib/files';
import type { Ctx } from './orders';
import { getSettings } from './settings';

const VALID_TONES: CardTone[] = ['iceRose', 'icePeriwinkle', 'iceMist'];
const RESERVED_SLUGS = new Set(['all', 'admin', 'new', 'api', 'mascot']);

export interface AdminAppSummaryDTO extends AppDTO {
  hasCustomIcon: boolean;
  packageCount: number;
  activePackageCount: number;
  availableStock: number;
  soldCount: number;
}

export interface AdminPackageDetailDTO {
  id: string;
  appId: string;
  days: number;
  price: number;
  active: boolean;
  sortOrder: number;
  available: number;
  reserved: number;
  sold: number;
  disabled: number;
}

const cleanStr = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function computeAppIconUrl(
  row: { id: string; icon_key?: string | null },
  legacyMedia?: Record<string, string | undefined>,
): string | null {
  const key = row.icon_key?.trim();
  if (key) {
    return `/api/app-icon/${encodeURIComponent(row.id)}?v=${encodeURIComponent(key.slice(-16))}`;
  }
  const leg = legacyMedia?.[row.id]?.trim();
  if (leg) {
    return `/api/media/${encodeURIComponent(row.id)}?v=${encodeURIComponent(leg.slice(-16))}`;
  }
  return null;
}

export function rowToAppDTO(row: any, legacyMedia?: Record<string, string | undefined>): AppDTO {
  const tone: CardTone = VALID_TONES.includes(row.card_tone) ? row.card_tone : 'iceRose';
  return {
    id: String(row.id),
    name: String(row.name || row.id),
    short: String(row.short_name || row.name || row.id),
    tagline: String(row.tagline ?? ''),
    badge: String(row.badge || 'POPULAR'),
    tier: String(row.tier || 'VIP'),
    tagChip: String(row.tag_chip || `${String(row.short_name || row.name).slice(0, 12)} • ${String(row.tier || 'VIP')}`),
    tone,
    description: String(row.description ?? ''),
    note: String(row.note ?? ''),
    loginGuide: String(row.login_guide ?? ''),
    iconUrl: computeAppIconUrl(row, legacyMedia),
    active: !!row.is_active,
    sortOrder: Number(row.sort_order ?? 0),
  };
}

export async function listPublicApps(db: D1Database, legacyMedia?: Record<string, string | undefined>): Promise<AppDTO[]> {
  const { results } = await db
    .prepare(`SELECT * FROM apps WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC`)
    .all<any>();
  return (results ?? []).map((r) => rowToAppDTO(r, legacyMedia));
}

export async function listAllAppsMap(db: D1Database): Promise<Map<string, AppDTO>> {
  const { results } = await db.prepare(`SELECT * FROM apps`).all<any>();
  const map = new Map<string, AppDTO>();
  for (const r of results ?? []) {
    map.set(String(r.id), rowToAppDTO(r));
  }
  return map;
}

export async function listAdminApps(ctx: Ctx): Promise<AdminAppSummaryDTO[]> {
  const db = ctx.env.DB;
  const now = ctx.now();
  const s = await getSettings(db);
  const [appRows, pkgAgg] = await db.batch<any>([
    db.prepare(`SELECT * FROM apps ORDER BY sort_order ASC, created_at ASC`),
    db
      .prepare(
        `SELECT p.app_id,
           COUNT(DISTINCT p.id) AS pkg_count,
           COUNT(DISTINCT CASE WHEN p.is_active = 1 THEN p.id END) AS active_pkg_count,
           SUM(CASE WHEN a.status = 'available' OR (a.status = 'reserved' AND a.reserved_until < ?1) THEN 1 ELSE 0 END) AS avail_stock,
           SUM(CASE WHEN a.status = 'sold' THEN 1 ELSE 0 END) AS sold_count
         FROM packages p
         LEFT JOIN accounts a ON a.package_id = p.id
         GROUP BY p.app_id`,
      )
      .bind(now),
  ]);

  const statByApp = new Map<string, any>();
  for (const r of pkgAgg.results ?? []) {
    statByApp.set(String(r.app_id), r);
  }

  return (appRows.results ?? []).map((r: any) => {
    const dto = rowToAppDTO(r, s.media);
    const st = statByApp.get(dto.id);
    const hasCustomIcon = !!(r.icon_key?.trim() || (s.media as Record<string, string>)[dto.id]?.trim());
    return {
      ...dto,
      hasCustomIcon,
      packageCount: Number(st?.pkg_count ?? 0),
      activePackageCount: Number(st?.active_pkg_count ?? 0),
      availableStock: Number(st?.avail_stock ?? 0),
      soldCount: Number(st?.sold_count ?? 0),
    };
  });
}

export async function getAdminAppDetail(ctx: Ctx, appId: string) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const row = await db.prepare(`SELECT * FROM apps WHERE id = ?`).bind(appId).first<any>();
  if (!row) throw new HttpError(404, 'not_found', 'ไม่พบแอปนี้ในระบบ');

  const s = await getSettings(db);
  const pkgRows = await db
    .prepare(
      `SELECT p.id, p.app_id, p.days, p.price_thb, p.is_active, p.sort_order,
         SUM(CASE WHEN a.status = 'available' OR (a.status = 'reserved' AND a.reserved_until < ?2) THEN 1 ELSE 0 END) AS available,
         SUM(CASE WHEN a.status = 'reserved' AND a.reserved_until >= ?2 THEN 1 ELSE 0 END) AS reserved,
         SUM(CASE WHEN a.status = 'sold' THEN 1 ELSE 0 END) AS sold,
         SUM(CASE WHEN a.status = 'disabled' THEN 1 ELSE 0 END) AS disabled
       FROM packages p
       LEFT JOIN accounts a ON a.package_id = p.id
       WHERE p.app_id = ?1
       GROUP BY p.id
       ORDER BY p.days ASC, p.sort_order ASC`,
    )
    .bind(appId, now)
    .all<any>();

  const hasCustomIcon = !!(row.icon_key?.trim() || (s.media as Record<string, string>)[appId]?.trim());
  const packages: AdminPackageDetailDTO[] = (pkgRows.results ?? []).map((r: any) => ({
    id: String(r.id),
    appId: String(r.app_id),
    days: Number(r.days),
    price: Number(r.price_thb),
    active: !!r.is_active,
    sortOrder: Number(r.sort_order ?? 0),
    available: Number(r.available ?? 0),
    reserved: Number(r.reserved ?? 0),
    sold: Number(r.sold ?? 0),
    disabled: Number(r.disabled ?? 0),
  }));

  return {
    app: { ...rowToAppDTO(row, s.media), hasCustomIcon },
    packages,
  };
}

function makeSlug(rawId: unknown, name: string): string {
  const manual = typeof rawId === 'string' ? rawId.trim().toLowerCase() : '';
  if (manual) {
    if (!/^[a-z0-9][a-z0-9_-]{1,28}$/.test(manual) || RESERVED_SLUGS.has(manual)) {
      throw new HttpError(400, 'bad_slug', 'รหัสแอป (Slug) ต้องเป็นภาษาอังกฤษพิมพ์เล็กหรือตัวเลข 2–29 ตัวอักษร เช่น wink, capcut-pro');
    }
    return manual;
  }
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20);
  const suffix = crypto.randomUUID().slice(0, 4);
  if (ascii.length >= 2 && !RESERVED_SLUGS.has(ascii)) {
    return ascii;
  }
  return `app-${suffix}`;
}

export async function createAppRecord(ctx: Ctx, body: any) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const name = cleanStr(body?.name, 60);
  if (!name) throw new HttpError(400, 'bad_name', 'กรุณากรอกชื่อแอป');

  let id = makeSlug(body?.id, name);
  const exists = await db.prepare('SELECT 1 FROM apps WHERE id = ?').bind(id).first();
  if (exists) {
    if (typeof body?.id === 'string' && body.id.trim()) {
      throw new HttpError(409, 'dup_app', `รหัสแอป "${id}" มีอยู่แล้ว กรุณาใช้รหัสอื่น`);
    }
    id = `${id.slice(0, 22)}-${crypto.randomUUID().slice(0, 4)}`;
  }

  const short = cleanStr(body?.short, 32) || name.slice(0, 32);
  const tier = cleanStr(body?.tier, 10).toUpperCase() || 'VIP';
  const badge = cleanStr(body?.badge, 22).toUpperCase() || 'NEW';
  const tagline = cleanStr(body?.tagline, 40) || `${short} Pass`;
  const tagChip = cleanStr(body?.tagChip, 24) || `${short.slice(0, 12)} • ${tier}`;
  const tone: CardTone = VALID_TONES.includes(body?.tone) ? body.tone : 'icePeriwinkle';
  const description = cleanStr(body?.description, 220) || `แพ็กเกจ ${name} พร้อมส่งรหัสอัตโนมัติตลอด 24 ชั่วโมง`;
  const note = cleanStr(body?.note, 140) || description.slice(0, 100);
  const loginGuide = cleanStr(body?.loginGuide, 1200);

  const maxSortRow = await db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM apps').first<{ m: number }>();
  const sortOrder = Number.isFinite(Number(body?.sortOrder)) ? Math.round(Number(body.sortOrder)) : Number(maxSortRow?.m ?? 0) + 1;

  const stmts = [
    db
      .prepare(
        `INSERT INTO apps (
           id, name, short_name, tagline, badge, tier, tag_chip, card_tone,
           description, note, login_guide, icon_key, is_active, sort_order, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, '', 1, ?12, ?13, ?13)`,
      )
      .bind(id, name, short, tagline, badge, tier, tagChip, tone, description, note, loginGuide, sortOrder, now),
  ];

  if (Array.isArray(body?.initialPackages)) {
    const seenDays = new Set<number>();
    for (const raw of body.initialPackages.slice(0, 12)) {
      const days = Math.round(Number(raw?.days));
      const price = Math.round(Number(raw?.price));
      if (!Number.isFinite(days) || days < 1 || days > 3650) continue;
      if (!Number.isFinite(price) || price < 1 || price > 100_000) continue;
      if (seenDays.has(days)) continue;
      seenDays.add(days);
      const pkgId = `${id}-${days}`;
      stmts.push(
        db
          .prepare(
            `INSERT INTO packages (id, app_id, days, price_thb, is_active, sort_order, updated_at)
             VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6)`,
          )
          .bind(pkgId, id, days, price, sortOrder * 100 + days, now),
      );
    }
  }

  await db.batch(stmts);
  return getAdminAppDetail(ctx, id);
}

export async function updateAppRecord(ctx: Ctx, id: string, body: any) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const cur = await db.prepare('SELECT * FROM apps WHERE id = ?').bind(id).first<any>();
  if (!cur) throw new HttpError(404, 'not_found', 'ไม่พบแอปนี้ในระบบ');

  const name = body?.name !== undefined ? cleanStr(body.name, 60) : String(cur.name);
  if (!name) throw new HttpError(400, 'bad_name', 'ชื่อแอปห้ามว่าง');
  const short = body?.short !== undefined ? cleanStr(body.short, 32) || name.slice(0, 32) : String(cur.short_name);
  const tagline = body?.tagline !== undefined ? cleanStr(body.tagline, 40) : String(cur.tagline ?? '');
  const badge = body?.badge !== undefined ? cleanStr(body.badge, 22) || 'POPULAR' : String(cur.badge);
  const tier = body?.tier !== undefined ? cleanStr(body.tier, 10) || 'VIP' : String(cur.tier);
  const tagChip = body?.tagChip !== undefined ? cleanStr(body.tagChip, 24) : String(cur.tag_chip ?? '');
  const tone: CardTone = body?.tone !== undefined && VALID_TONES.includes(body.tone) ? body.tone : (cur.card_tone as CardTone);
  const description = body?.description !== undefined ? cleanStr(body.description, 220) : String(cur.description ?? '');
  const note = body?.note !== undefined ? cleanStr(body.note, 140) : String(cur.note ?? '');
  const loginGuide = body?.loginGuide !== undefined ? cleanStr(body.loginGuide, 1200) : String(cur.login_guide ?? '');
  const isActive = body?.active !== undefined ? (body.active ? 1 : 0) : Number(cur.is_active);
  const sortOrder =
    body?.sortOrder !== undefined && Number.isFinite(Number(body.sortOrder))
      ? Math.max(0, Math.min(999, Math.round(Number(body.sortOrder))))
      : Number(cur.sort_order ?? 0);

  await db
    .prepare(
      `UPDATE apps SET
         name = ?2, short_name = ?3, tagline = ?4, badge = ?5, tier = ?6, tag_chip = ?7,
         card_tone = ?8, description = ?9, note = ?10, login_guide = ?11,
         is_active = ?12, sort_order = ?13, updated_at = ?14
       WHERE id = ?1`,
    )
    .bind(id, name, short, tagline, badge, tier, tagChip, tone, description, note, loginGuide, isActive, sortOrder, now)
    .run();

  return getAdminAppDetail(ctx, id);
}

export async function uploadAppIcon(ctx: Ctx, id: string, file: unknown) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const cur = await db.prepare('SELECT id, icon_key FROM apps WHERE id = ?').bind(id).first<{ id: string; icon_key: string }>();
  if (!cur) throw new HttpError(404, 'not_found', 'ไม่พบแอปนี้ในระบบ');

  const img = await readImage(file);
  const key = `public/app-icon-${id}-${crypto.randomUUID()}.${img.ext}`;
  await ctx.env.SLIPS.put(key, img.bytes, { httpMetadata: { contentType: img.type } });
  await db.prepare('UPDATE apps SET icon_key = ?2, updated_at = ?3 WHERE id = ?1').bind(id, key, now).run();
  if (cur.icon_key) {
    await ctx.env.SLIPS.delete(cur.icon_key).catch(() => {});
  }
  return getAdminAppDetail(ctx, id);
}

export async function deleteAppIcon(ctx: Ctx, id: string) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const cur = await db.prepare('SELECT id, icon_key FROM apps WHERE id = ?').bind(id).first<{ id: string; icon_key: string }>();
  if (!cur) throw new HttpError(404, 'not_found', 'ไม่พบแอปนี้ในระบบ');

  await db.prepare(`UPDATE apps SET icon_key = '', updated_at = ?2 WHERE id = ?1`).bind(id, now).run();
  if (cur.icon_key) {
    await ctx.env.SLIPS.delete(cur.icon_key).catch(() => {});
  }
  // หากเป็น 3 แอปเดิมที่อาจมีรูปเก่าใน settings.media ให้ล้างด้วยเพื่อให้กลับไปใช้ไอคอนมาตรฐานได้สะอาด
  if (id === 'meitu' || id === 'xvip' || id === 'xsvip') {
    const s = await getSettings(db);
    const oldMediaKey = s.media[id];
    if (oldMediaKey) {
      await db
        .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = ?2, updated_at = ?3')
        .bind('media', JSON.stringify({ ...s.media, [id]: '' }), now)
        .run();
      await ctx.env.SLIPS.delete(oldMediaKey).catch(() => {});
    }
  }
  return getAdminAppDetail(ctx, id);
}

export async function getAppIconObject(ctx: Ctx, id: string) {
  const row = await ctx.env.DB.prepare('SELECT icon_key FROM apps WHERE id = ?').bind(id).first<{ icon_key: string }>();
  if (!row?.icon_key) return null;
  return ctx.env.SLIPS.get(row.icon_key);
}

export async function deleteAppRecord(ctx: Ctx, id: string) {
  const db = ctx.env.DB;
  const cur = await db.prepare('SELECT id, icon_key FROM apps WHERE id = ?').bind(id).first<{ id: string; icon_key: string }>();
  if (!cur) throw new HttpError(404, 'not_found', 'ไม่พบแอปนี้ในระบบ');

  const usedOrder = await db
    .prepare(
      `SELECT 1 FROM orders
       WHERE app_id = ?1
          OR package_id IN (SELECT id FROM packages WHERE app_id = ?1)
       LIMIT 1`,
    )
    .bind(id)
    .first();
  if (usedOrder) {
    throw new HttpError(
      409,
      'app_has_orders',
      'แอปนี้มีประวัติคำสั่งซื้อแล้ว แนะนำให้กด "ซ่อนจากหน้าร้าน" แทนการลบ เพื่อเก็บข้อมูลออเดอร์ย้อนหลังไว้ครบถ้วน',
    );
  }

  const activeAcc = await db
    .prepare(
      `SELECT 1 FROM accounts
       WHERE package_id IN (SELECT id FROM packages WHERE app_id = ?1)
         AND status IN ('reserved', 'sold')
       LIMIT 1`,
    )
    .bind(id)
    .first();
  if (activeAcc) {
    throw new HttpError(409, 'app_has_sold', 'แอปนี้มีบัญชีที่กำลังจองหรือขายไปแล้ว แนะนำให้กดซ่อนจากหน้าร้านแทน');
  }

  await db.batch([
    db.prepare(`DELETE FROM accounts WHERE package_id IN (SELECT id FROM packages WHERE app_id = ?1)`).bind(id),
    db.prepare(`DELETE FROM packages WHERE app_id = ?1`).bind(id),
    db.prepare(`DELETE FROM apps WHERE id = ?1`).bind(id),
  ]);
  if (cur.icon_key) {
    await ctx.env.SLIPS.delete(cur.icon_key).catch(() => {});
  }
  return { ok: true };
}

// ---------- จัดการแพ็กเกจรายแอป (เพิ่ม / แก้ไข / ลบ) ----------
export async function createPackageRecord(ctx: Ctx, body: any) {
  const db = ctx.env.DB;
  const now = ctx.now();
  const appId = cleanStr(body?.appId, 32);
  const days = Math.round(Number(body?.days));
  const price = Math.round(Number(body?.price));

  if (!appId) throw new HttpError(400, 'bad_app', 'กรุณาระบุแอป');
  if (!Number.isFinite(days) || days < 1 || days > 3650) {
    throw new HttpError(400, 'bad_days', 'จำนวนวันต้องอยู่ระหว่าง 1–3,650 วัน');
  }
  if (!Number.isFinite(price) || price < 1 || price > 100_000) {
    throw new HttpError(400, 'bad_price', 'ราคาต้องอยู่ระหว่าง 1–100,000 บาท');
  }

  const app = await db.prepare('SELECT id, sort_order FROM apps WHERE id = ?').bind(appId).first<{ id: string; sort_order: number }>();
  if (!app) throw new HttpError(404, 'not_found', 'ไม่พบแอปนี้ในระบบ');

  const dup = await db
    .prepare('SELECT id FROM packages WHERE app_id = ?1 AND days = ?2')
    .bind(appId, days)
    .first<{ id: string }>();
  if (dup) {
    throw new HttpError(409, 'dup_package', `แอปนี้มีแพ็กเกจ ${days} วันอยู่แล้ว (${dup.id})`);
  }

  let pkgId = `${appId}-${days}`;
  const idTaken = await db.prepare('SELECT 1 FROM packages WHERE id = ?').bind(pkgId).first();
  if (idTaken) pkgId = `${appId}-${days}-${crypto.randomUUID().slice(0, 4)}`;

  const sortOrder = Number(app.sort_order ?? 1) * 100 + days;
  await db
    .prepare(
      `INSERT INTO packages (id, app_id, days, price_thb, is_active, sort_order, updated_at)
       VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6)`,
    )
    .bind(pkgId, appId, days, price, sortOrder, now)
    .run();

  return { id: pkgId, appId, days, price, active: true, sortOrder };
}

export async function deletePackageRecord(ctx: Ctx, id: string) {
  const db = ctx.env.DB;
  const pkg = await db.prepare('SELECT id FROM packages WHERE id = ?').bind(id).first<{ id: string }>();
  if (!pkg) throw new HttpError(404, 'not_found', 'ไม่พบแพ็กเกจนี้');

  const hasOrder = await db
    .prepare(`SELECT 1 FROM orders WHERE package_id = ?1 OR items_json LIKE ?2 LIMIT 1`)
    .bind(id, `%"${id}"%`)
    .first();
  const hasSold = await db
    .prepare(`SELECT 1 FROM accounts WHERE package_id = ?1 AND status IN ('reserved', 'sold') LIMIT 1`)
    .bind(id)
    .first();

  if (hasOrder || hasSold) {
    throw new HttpError(
      409,
      'package_in_use',
      'แพ็กเกจนี้เคยมีออเดอร์แล้ว แนะนำให้กด "ซ่อนแพ็กเกจ" แทนการลบ เพื่อเก็บประวัติออเดอร์เดิมไว้',
    );
  }

  await db.batch([
    db.prepare(`DELETE FROM accounts WHERE package_id = ?1`).bind(id),
    db.prepare(`DELETE FROM packages WHERE id = ?1`).bind(id),
  ]);
  return { ok: true };
}
