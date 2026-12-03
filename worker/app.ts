import { Hono, type Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { HttpError, type Env } from './env';
import { makeVerifier, resolveVerifier, type SlipVerifier } from './lib/slip/verifier';
import { readImage } from './lib/files';
import { rateLimit } from './lib/ratelimit';
import * as orders from './services/orders';
import * as admin from './services/admin';
import * as extras from './services/extras';
import * as appsService from './services/apps';
import { MEDIA_SLOTS, getSettings, saveSettings, setRaw, toAdminSettings, toPublic } from './services/settings';
import type { MediaSlot } from '../shared/catalog';

type Vars = { admin: { id: string; email: string }; ctx: orders.Ctx };
type C = Context<{ Bindings: Env; Variables: Vars }>;

export interface AppOptions {
  now?: () => number;
  verifier?: (env: Env) => SlipVerifier;
}

const ip = (c: C) => c.req.header('cf-connecting-ip') ?? 'local';

async function json(c: C) {
  try {
    return await c.req.json();
  } catch {
    throw new HttpError(400, 'bad_json', 'ข้อมูลไม่ถูกต้อง');
  }
}

export function createApp(opts: AppOptions = {}) {
  const app = new Hono<{ Bindings: Env; Variables: Vars }>().basePath('/api');

  app.use('*', async (c, next) => {
    c.set('ctx', {
      env: c.env,
      now: opts.now ?? Date.now,
      verifier: (opts.verifier ?? makeVerifier)(c.env),
      customVerifier: !!opts.verifier,
      waitUntil: (promise: Promise<unknown>) => {
        try {
          c.executionCtx.waitUntil(promise);
        } catch {
          promise.catch(() => {});
        }
      },
    });
    await next();
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    if (new URL(c.req.url).protocol === 'https:') {
      c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
  });

  // กัน CSRF: คำขอที่เปลี่ยนข้อมูลต้องมาจากโดเมนเดียวกัน (รองรับ Sec-Fetch-Site, Origin, Referer และ X-Requested-With)
  app.use('*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      const reqHost = new URL(c.req.url).host;
      const sfs = c.req.header('sec-fetch-site');
      if (sfs === 'cross-site') throw new HttpError(403, 'bad_origin', 'ไม่อนุญาต');
      const origin = c.req.header('origin');
      if (origin !== undefined) {
        try {
          if (new URL(origin).host !== reqHost) throw new HttpError(403, 'bad_origin', 'ไม่อนุญาต');
        } catch (e) {
          if (e instanceof HttpError) throw e;
          throw new HttpError(403, 'bad_origin', 'ไม่อนุญาต');
        }
      } else {
        const ref = c.req.header('referer');
        if (ref) {
          try {
            if (new URL(ref).host !== reqHost) throw new HttpError(403, 'bad_origin', 'ไม่อนุญาต');
          } catch (e) {
            if (e instanceof HttpError) throw e;
            throw new HttpError(403, 'bad_origin', 'ไม่อนุญาต');
          }
        } else if (c.env.ENVIRONMENT === 'production' && sfs !== 'same-origin' && c.req.header('x-requested-with') !== 'svip-ellie') {
          throw new HttpError(403, 'bad_origin', 'ไม่อนุญาต');
        }
      }
    }
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.code, message: err.message }, err.status as any);
    console.error(err);
    return c.json({ error: 'server_error', message: 'ระบบขัดข้อง ลองใหม่อีกครั้ง หรือติดต่อ LINE ร้าน' }, 500);
  });
  app.notFound((c) => c.json({ error: 'not_found', message: 'ไม่พบ' }, 404));

  // ---------- หน้าร้าน ----------
  app.get('/bootstrap', async (c) => {
    const ctx = c.get('ctx');
    const now = ctx.now();
    // ดึงข้อมูลเริ่มต้นของหน้าร้านทั้งหมดใน D1 batch เดียว ลดเวลาโหลดครั้งแรกเกินครึ่ง
    const [appRes, pkgRes, setRes, revRows, revAgg] = await c.env.DB.batch<any>([
      c.env.DB.prepare(`SELECT * FROM apps WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC`),
      c.env.DB.prepare(
        `SELECT p.id, p.app_id, p.days, p.price_thb,
           (SELECT COUNT(*) FROM accounts a WHERE a.package_id = p.id
              AND (a.status = 'available' OR (a.status = 'reserved' AND a.reserved_until < ?1))) AS available
         FROM packages p
         LEFT JOIN apps ap ON ap.id = p.app_id
         WHERE p.is_active = 1 AND COALESCE(ap.is_active, 1) = 1
         ORDER BY COALESCE(ap.sort_order, 99), p.days, p.sort_order`,
      ).bind(now),
      c.env.DB.prepare('SELECT key, value FROM settings'),
      c.env.DB.prepare(
        `SELECT id, customer_name, rating, comment, package_label, created_at
         FROM reviews WHERE is_visible = 1 ORDER BY created_at DESC LIMIT 12`,
      ),
      c.env.DB.prepare(`SELECT COUNT(*) AS count, COALESCE(AVG(rating), 0) AS avg FROM reviews WHERE is_visible = 1`),
    ]);
    const packages = (pkgRes.results ?? []).map((r: any) => ({
      id: r.id,
      appId: r.app_id,
      days: r.days,
      price: r.price_thb,
      available: r.available,
    }));
    const s = await getSettings(c.env.DB, setRes.results);
    const apps = (appRes.results ?? []).map((r: any) => appsService.rowToAppDTO(r, s.media));
    const v = ctx.customVerifier ? ctx.verifier : await resolveVerifier(c.env, s.slipApi);
    const stat = revAgg.results?.[0] ?? { count: 0, avg: 0 };
    return c.json({
      apps,
      packages,
      settings: toPublic(s, v.name === 'mock'),
      reviews: {
        reviews: (revRows.results ?? []).map((r: any) => ({
          id: r.id,
          customerName: r.customer_name,
          rating: r.rating,
          comment: r.comment,
          packageLabel: r.package_label,
          createdAt: r.created_at,
        })),
        count: Number(stat.count ?? 0),
        avg: Number(stat.avg ?? 0),
      },
    });
  });

  app.get('/apps', async (c) => {
    const s = await getSettings(c.env.DB);
    return c.json(await appsService.listPublicApps(c.env.DB, s.media));
  });

  app.get('/app-icon/:id', async (c) => {
    const obj = await appsService.getAppIconObject(c.get('ctx'), c.req.param('id'));
    if (!obj) throw new HttpError(404, 'not_found', 'ไม่พบรูปไอคอนแอป');
    return new Response(obj.body, {
      headers: {
        'Content-Type': obj.httpMetadata?.contentType ?? 'image/png',
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  });

  app.get('/packages', async (c) => c.json(await orders.listPackages(c.get('ctx'))));

  app.get('/settings', async (c) => {
    const ctx = c.get('ctx');
    const s = await getSettings(c.env.DB);
    const v = ctx.customVerifier ? ctx.verifier : await resolveVerifier(c.env, s.slipApi);
    return c.json(toPublic(s, v.name === 'mock'));
  });
  app.get('/guide-images/:appId/:imageId', async (c) => {
    const { appId, imageId } = c.req.param();
    const settings = await getSettings(c.env.DB);
    const image = settings.guide.appGuides[appId]?.images.find((entry) => entry.id === imageId && entry.key);
    const object = image?.key ? await c.env.SLIPS.get(image.key) : null;
    if (!object) throw new HttpError(404, 'not_found', 'ไม่พบรูปคู่มือ');
    return new Response(object.body, {
      headers: {
        'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  });

  app.get('/qr', async (c) => {
    const s = await getSettings(c.env.DB);
    const obj = s.payment.qrKey ? await c.env.SLIPS.get(s.payment.qrKey) : null;
    if (!obj) throw new HttpError(404, 'not_found', 'ไม่มี QR');
    return new Response(obj.body, {
      headers: {
        'Content-Type': obj.httpMetadata?.contentType ?? 'image/png',
        'Cache-Control': 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  });

  app.get('/media/:slot', async (c) => {
    const slot = c.req.param('slot') as MediaSlot;
    if (!MEDIA_SLOTS.includes(slot)) throw new HttpError(404, 'not_found', 'ไม่พบรูป');
    const s = await getSettings(c.env.DB);
    const key = s.media[slot];
    const obj = key ? await c.env.SLIPS.get(key) : null;
    if (!obj) throw new HttpError(404, 'not_found', 'ไม่พบรูป');
    return new Response(obj.body, {
      headers: {
        'Content-Type': obj.httpMetadata?.contentType ?? 'image/png',
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  });

  app.post('/orders', async (c) => {
    const ctx = c.get('ctx');
    await rateLimit(c.env.DB, `order:ip:${ip(c)}`, 20, 3_600_000, ctx.now());
    return c.json(await orders.createOrder(ctx, await json(c)), 201);
  });
  app.post('/orders/lookup', async (c) => {
    const body = await json(c);
    return c.json(await orders.lookupOrder(c.get('ctx'), body?.code, body?.line, ip(c)));
  });
  app.get('/orders/:token', async (c) => c.json(await orders.getOrder(c.get('ctx'), c.req.param('token'))));
  app.post('/orders/:token/slip', async (c) => {
    const len = Number(c.req.header('content-length') ?? 0);
    if (len > 6 * 1024 * 1024) throw new HttpError(413, 'too_large', 'ไฟล์ใหญ่เกิน 5 MB');
    const form = await c.req.formData().catch(() => null);
    if (!form) throw new HttpError(400, 'no_file', 'กรุณาแนบรูปสลิป');
    return c.json(await orders.submitSlip(c.get('ctx'), c.req.param('token'), form.get('slip'), ip(c)));
  });
  app.post('/orders/:token/reveal', async (c) => c.json(await orders.reveal(c.get('ctx'), c.req.param('token'))));
  app.post('/orders/:token/cancel', async (c) => {
    const ctx = c.get('ctx');
    await rateLimit(c.env.DB, `cancel:ip:${ip(c)}`, 20, 15 * 60_000, ctx.now());
    return c.json(await orders.cancelOrder(ctx, c.req.param('token')));
  });
  app.post('/orders/:token/claim', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    return c.json(await orders.claim(c.get('ctx'), c.req.param('token'), body?.reason));
  });
  app.post('/orders/:token/review', async (c) => {
    const ctx = c.get('ctx');
    await rateLimit(c.env.DB, `review:ip:${ip(c)}`, 10, 15 * 60_000, ctx.now());
    return c.json(await extras.submitReview(ctx, c.req.param('token'), await json(c)), 201);
  });
  app.post('/coupons/preview', async (c) => {
    const ctx = c.get('ctx');
    await rateLimit(c.env.DB, `coupon:ip:${ip(c)}`, 20, 15 * 60_000, ctx.now());
    return c.json(await extras.previewCoupon(ctx, await json(c)));
  });
  app.get('/reviews', async (c) => c.json(await extras.listPublicReviews(c.get('ctx'))));

  // ---------- หลังบ้าน ----------
  const secure = (c: C) => new URL(c.req.url).protocol === 'https:';

  app.get('/admin/status', async (c) => {
    const ctx = c.get('ctx');
    const [hasAdmin, me] = await Promise.all([
      admin.hasAnyAdmin(ctx),
      admin.sessionAdmin(ctx, getCookie(c, admin.SESSION_COOKIE)),
    ]);
    return c.json({ hasAdmin, admin: me });
  });

  app.post('/admin/bootstrap', async (c) => {
    const body = await json(c);
    const r = await admin.bootstrapAdmin(c.get('ctx'), body?.email, body?.password, ip(c));
    setCookie(c, admin.SESSION_COOKIE, r.token, { httpOnly: true, secure: secure(c), sameSite: 'Strict', path: '/api', maxAge: r.maxAge });
    return c.json({ admin: r.admin }, 201);
  });

  app.post('/admin/login', async (c) => {
    const body = await json(c);
    const r = await admin.login(c.get('ctx'), body?.email, body?.password, ip(c));
    setCookie(c, admin.SESSION_COOKIE, r.token, { httpOnly: true, secure: secure(c), sameSite: 'Strict', path: '/api', maxAge: r.maxAge });
    return c.json({ admin: r.admin });
  });
  app.post('/admin/logout', async (c) => {
    await admin.logout(c.get('ctx'), getCookie(c, admin.SESSION_COOKIE));
    deleteCookie(c, admin.SESSION_COOKIE, { path: '/api', secure: secure(c) });
    return c.json({ ok: true });
  });

  // ทุก API หลังบ้านที่เหลือต้องผ่านการตรวจสิทธิ์ (เช็กตรงตาม path เท่านั้น)
  const PUBLIC_ADMIN_PATHS = new Set(['/api/admin/status', '/api/admin/bootstrap', '/api/admin/login', '/api/admin/logout']);
  app.use('/admin/*', async (c, next) => {
    if (PUBLIC_ADMIN_PATHS.has(c.req.path)) return next();
    const a = await admin.sessionAdmin(c.get('ctx'), getCookie(c, admin.SESSION_COOKIE));
    if (!a) throw new HttpError(401, 'unauthorized', 'กรุณาเข้าสู่ระบบ');
    c.set('admin', a);
    await next();
  });

  app.get('/admin/me', (c) => c.json({ admin: c.get('admin') }));
  app.post('/admin/password', async (c) => {
    const body = await json(c);
    const r = await admin.changePassword(c.get('ctx'), c.get('admin').id, body?.currentPassword, body?.newPassword);
    setCookie(c, admin.SESSION_COOKIE, r.token, { httpOnly: true, secure: secure(c), sameSite: 'Strict', path: '/api', maxAge: r.maxAge });
    return c.json({ ok: true });
  });
  app.get('/admin/dashboard', async (c) => c.json(await admin.dashboard(c.get('ctx'))));
  app.get('/admin/analytics', async (c) => c.json(await extras.analytics(c.get('ctx'))));
  app.get('/admin/orders/export', async (c) => {
    const csv = await extras.exportOrdersCsv(c.get('ctx'));
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="svip-ellie-orders.csv"',
        'Cache-Control': 'no-store',
      },
    });
  });
  app.post('/admin/orders/:id/replace-account', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const res = await extras.replaceClaimAccount(c.get('ctx'), c.req.param('id'), c.get('admin').id, body?.accountId);
    await extras.logAudit(
      c.get('ctx'),
      c.get('admin').email,
      'replace_claim',
      c.req.param('id'),
      res.replacedPhone ? `เปลี่ยน ${res.replacedPhone} → ${res.newPhone}` : `ส่งบัญชีใหม่ ${res.newPhone}`,
    );
    return c.json(res);
  });
  app.get('/admin/audit', async (c) => c.json(await extras.listAuditLogs(c.get('ctx'))));
  app.post('/admin/notify/test', async (c) => c.json(await extras.testNotification(c.get('ctx'))));
  app.get('/admin/slip-api/quota', async (c) => c.json(await extras.testSlipOkConnection(c.get('ctx'))));
  app.get('/admin/coupons', async (c) => c.json(await extras.listCoupons(c.get('ctx'))));
  app.post('/admin/coupons', async (c) => {
    const r = await extras.createCoupon(c.get('ctx'), await json(c));
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'create_coupon', r.code);
    return c.json(r, 201);
  });
  app.patch('/admin/coupons/:code', async (c) => {
    const active = !!(await json(c))?.active;
    await extras.toggleCoupon(c.get('ctx'), c.req.param('code'), active);
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'toggle_coupon', c.req.param('code'), active ? 'เปิดใช้งาน' : 'ปิดใช้งาน');
    return c.json({ ok: true });
  });
  app.delete('/admin/coupons/:code', async (c) => {
    await extras.deleteCoupon(c.get('ctx'), c.req.param('code'));
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'delete_coupon', c.req.param('code'));
    return c.json({ ok: true });
  });
  app.get('/admin/reviews', async (c) => c.json(await extras.listAdminReviews(c.get('ctx'))));
  app.patch('/admin/reviews/:id', async (c) => {
    await extras.toggleReview(c.get('ctx'), c.req.param('id'), !!(await json(c))?.visible);
    return c.json({ ok: true });
  });
  app.delete('/admin/reviews/:id', async (c) => {
    await extras.deleteReview(c.get('ctx'), c.req.param('id'));
    return c.json({ ok: true });
  });
  app.get('/admin/stock', async (c) => c.json(await admin.stock(c.get('ctx'))));
  app.get('/admin/stock/:packageId', async (c) => c.json(await admin.listAccounts(c.get('ctx'), c.req.param('packageId'))));
  app.post('/admin/accounts', async (c) => {
    const body = await json(c);
    const res = await admin.addAccounts(c.get('ctx'), body);
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'add_accounts', String(body?.packageId ?? ''), `เพิ่ม ${res.added} สิทธิ์/บัญชี`);
    return c.json(res, 201);
  });
  app.get('/admin/accounts/:id/password', async (c) => c.json(await admin.getAccountPassword(c.get('ctx'), c.req.param('id'))));
  app.patch('/admin/accounts/:id', async (c) => {
    const body = await json(c);
    await admin.updateAccount(c.get('ctx'), c.req.param('id'), body);
    await extras.logAudit(
      c.get('ctx'),
      c.get('admin').email,
      'update_account',
      c.req.param('id'),
      [body?.phone ? `เบอร์ ${body.phone}` : '', body?.password ? 'เปลี่ยนรหัสผ่าน' : '', body?.status ? `สถานะ ${body.status}` : '']
        .filter(Boolean)
        .join(', '),
    );
    return c.json({ ok: true });
  });
  app.delete('/admin/accounts/:id', async (c) => {
    await admin.deleteAccount(c.get('ctx'), c.req.param('id'));
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'delete_account', c.req.param('id'));
    return c.json({ ok: true });
  });
  app.get('/admin/apps', async (c) => c.json(await appsService.listAdminApps(c.get('ctx'))));
  app.post('/admin/apps', async (c) => {
    const body = await json(c);
    const res = await appsService.createAppRecord(c.get('ctx'), body);
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'create_app', res.app.id, res.app.name);
    return c.json(res, 201);
  });
  app.get('/admin/apps/:id', async (c) => c.json(await appsService.getAdminAppDetail(c.get('ctx'), c.req.param('id'))));
  app.patch('/admin/apps/:id', async (c) => {
    const body = await json(c);
    const res = await appsService.updateAppRecord(c.get('ctx'), c.req.param('id'), body);
    await extras.logAudit(
      c.get('ctx'),
      c.get('admin').email,
      'update_app',
      res.app.id,
      `${res.app.name}${body?.active !== undefined ? (body.active ? ' (เปิดแสดง)' : ' (ซ่อน)') : ''}`,
    );
    return c.json(res);
  });
  app.delete('/admin/apps/:id', async (c) => {
    const id = c.req.param('id');
    const res = await appsService.deleteAppRecord(c.get('ctx'), id);
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'delete_app', id);
    return c.json(res);
  });
  app.put('/admin/apps/:id/icon', async (c) => {
    const id = c.req.param('id');
    const form = await c.req.formData().catch(() => null);
    const res = await appsService.uploadAppIcon(c.get('ctx'), id, form?.get('file'));
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'upload_app_icon', id);
    return c.json(res);
  });
  app.delete('/admin/apps/:id/icon', async (c) => {
    const id = c.req.param('id');
    const res = await appsService.deleteAppIcon(c.get('ctx'), id);
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'delete_app_icon', id);
    return c.json(res);
  });

  app.post('/admin/packages', async (c) => {
    const body = await json(c);
    const res = await appsService.createPackageRecord(c.get('ctx'), body);
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'create_package', res.id, `${res.days} วัน ราคา ${res.price} ฿`);
    return c.json(res, 201);
  });
  app.patch('/admin/packages/:id', async (c) => {
    const body = await json(c);
    await admin.setPrice(c.get('ctx'), c.req.param('id'), body);
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'update_package', c.req.param('id'), `ราคา ${body?.price}${body?.active !== undefined ? (body.active ? ' (เปิดขาย)' : ' (ซ่อน)') : ''}`);
    return c.json({ ok: true });
  });
  app.delete('/admin/packages/:id', async (c) => {
    const id = c.req.param('id');
    const res = await appsService.deletePackageRecord(c.get('ctx'), id);
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'delete_package', id);
    return c.json(res);
  });
  app.get('/admin/orders', async (c) => c.json(await admin.listOrders(c.get('ctx'), c.req.query('status'), c.req.query('q'))));
  app.post('/admin/orders/:id/approve', async (c) => {
    await admin.approveOrder(c.get('ctx'), c.req.param('id'));
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'approve_order', c.req.param('id'));
    return c.json({ ok: true });
  });
  app.post('/admin/orders/:id/reject', async (c) => {
    await admin.rejectOrder(c.get('ctx'), c.req.param('id'));
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'reject_order', c.req.param('id'));
    return c.json({ ok: true });
  });
  app.post('/admin/orders/:id/close-claim', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    await admin.closeClaim(c.get('ctx'), c.req.param('id'), c.get('admin').id, body?.note);
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'close_claim', c.req.param('id'), typeof body?.note === 'string' ? body.note : undefined);
    return c.json({ ok: true });
  });
  app.get('/admin/slips/rejected', async (c) => c.json(await admin.rejectedSlips(c.get('ctx'))));
  app.get('/admin/slips/:id/image', async (c) => {
    const s = await c.env.DB.prepare('SELECT storage_key, content_type FROM slips WHERE id = ?').bind(c.req.param('id')).first<{ storage_key: string | null; content_type: string }>();
    const obj = s?.storage_key ? await c.env.SLIPS.get(s.storage_key) : null;
    if (!obj) throw new HttpError(404, 'not_found', 'ไฟล์สลิปถูกลบแล้วหรือไม่มีอยู่');
    return new Response(obj.body, {
      headers: {
        'Content-Type': s!.content_type,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  });
  app.get('/admin/settings', async (c) => c.json(toAdminSettings(await getSettings(c.env.DB))));
  app.put('/admin/settings/:key', async (c) => {
    const key = c.req.param('key');
    const body = await json(c);
    const oldGuide = key === 'guide' && body?.replaceAppGuides === true ? (await getSettings(c.env.DB)).guide : null;
    const res = await saveSettings(c.env.DB, c.env.ACCOUNT_ENC_KEY, key, body, c.get('ctx').now());
    if (oldGuide) {
      const updated = await getSettings(c.env.DB);
      const retainedKeys = new Set(Object.values(updated.guide.appGuides).flatMap((guide) => guide.images.flatMap((image) => image.key ? [image.key] : [])));
      const removedKeys = Object.values(oldGuide.appGuides).flatMap((guide) => guide.images.flatMap((image) => image.key && !retainedKeys.has(image.key) ? [image.key] : []));
      await Promise.all(removedKeys.map((imageKey) => c.env.SLIPS.delete(imageKey)));
    }
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'save_settings', key);
    return c.json(res);
  });
  app.put('/admin/qr', async (c) => {
    const form = await c.req.formData().catch(() => null);
    const img = await readImage(form?.get('qr'));
    const key = `public/qr-${crypto.randomUUID()}.${img.ext}`;
    await c.env.SLIPS.put(key, img.bytes, { httpMetadata: { contentType: img.type } });
    const s = await getSettings(c.env.DB);
    const old = s.payment.qrKey;
    await setRaw(c.env.DB, 'payment', { ...s.payment, qrKey: key }, c.get('ctx').now());
    if (old) await c.env.SLIPS.delete(old);
    return c.json({ ok: true });
  });

  app.put('/admin/guide-images/:appId/:imageId', async (c) => {
    const { appId, imageId } = c.req.param();
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(appId) || !/^[a-zA-Z0-9_-]{1,80}$/.test(imageId)) {
      throw new HttpError(400, 'bad_image_id', 'รหัสรูปคู่มือไม่ถูกต้อง');
    }
    const img = await readImage((await c.req.formData().catch(() => null))?.get('file'));
    const settings = await getSettings(c.env.DB);
    const guide = settings.guide.appGuides[appId] ?? { title: appId, note: '', steps: [], images: [] };
    settings.guide.appGuides[appId] = guide;
    const key = `public/guide-${appId}-${imageId}-${crypto.randomUUID()}.${img.ext}`;
    await c.env.SLIPS.put(key, img.bytes, { httpMetadata: { contentType: img.type } });
    const previousImage = guide.images.find((image) => image.id === imageId);
    const oldKey = previousImage?.key;
    guide.images = [...guide.images.filter((image) => image.id !== imageId), { id: imageId, key, caption: previousImage?.caption || '' }];
    await setRaw(c.env.DB, 'guide', settings.guide, c.get('ctx').now());
    if (oldKey) await c.env.SLIPS.delete(oldKey);
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'upload_guide_image', appId, imageId);
    return c.json({ id: imageId, key });
  });

  app.delete('/admin/guide-images/:appId/:imageId', async (c) => {
    const { appId, imageId } = c.req.param();
    const settings = await getSettings(c.env.DB);
    const guide = settings.guide.appGuides[appId];
    if (!guide) throw new HttpError(404, 'not_found', 'ไม่พบคู่มือแอป');
    const image = guide.images.find((entry) => entry.id === imageId);
    guide.images = guide.images.filter((entry) => entry.id !== imageId);
    await setRaw(c.env.DB, 'guide', settings.guide, c.get('ctx').now());
    if (image?.key) await c.env.SLIPS.delete(image.key);
    await extras.logAudit(c.get('ctx'), c.get('admin').email, 'delete_guide_image', appId, imageId);
    return c.json({ ok: true });
  });

  app.put('/admin/media/:slot', async (c) => {
    const slot = c.req.param('slot') as MediaSlot;
    if (!MEDIA_SLOTS.includes(slot)) throw new HttpError(404, 'not_found', 'ไม่พบตำแหน่งรูป');
    const form = await c.req.formData().catch(() => null);
    const img = await readImage(form?.get('file'));
    const key = `public/media-${slot}-${crypto.randomUUID()}.${img.ext}`;
    await c.env.SLIPS.put(key, img.bytes, { httpMetadata: { contentType: img.type } });
    const s = await getSettings(c.env.DB);
    const old = s.media[slot];
    await setRaw(c.env.DB, 'media', { ...s.media, [slot]: key }, c.get('ctx').now());
    if (old) await c.env.SLIPS.delete(old);
    return c.json({ ok: true, key });
  });

  app.delete('/admin/media/:slot', async (c) => {
    const slot = c.req.param('slot') as MediaSlot;
    if (!MEDIA_SLOTS.includes(slot)) throw new HttpError(404, 'not_found', 'ไม่พบตำแหน่งรูป');
    const s = await getSettings(c.env.DB);
    const old = s.media[slot];
    await setRaw(c.env.DB, 'media', { ...s.media, [slot]: '' }, c.get('ctx').now());
    if (old) await c.env.SLIPS.delete(old);
    return c.json({ ok: true });
  });

  return app;
}
