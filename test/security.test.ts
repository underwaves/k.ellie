import { describe, expect, it, vi } from 'vitest';
import { buildPromptPayPayload } from '../shared/promptpay';
import { makeVerifier, normalizeSlipOkBranchId, receiverMatches, resolveVerifier, slipOkVerifier } from '../worker/lib/slip/verifier';
import { housekeeping } from '../worker/services/orders';
import { fakePng, setupTestEnv } from './helpers';

describe('Svip By Ellie Lyn — security audit & penetration tests', () => {
  it('S1. CSRF & Security Headers: บล็อก cross-origin, Origin: null, malformed Origin และแนบ header ความปลอดภัยครบ', async () => {
    const t = await setupTestEnv();
    await t.addAccount('meitu-30', '081-100-0001', 'SEC-PASS-1');

    // Cross-origin POST -> 403
    const rCross = await t.req('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ packageId: 'meitu-30', line: 'csrf', agree: true }),
    });
    expect(rCross.status).toBe(403);

    // Sandboxed iframe Origin: null -> 403 (ต้องไม่ใช่ 500)
    const rNull = await t.req('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'null' },
      body: JSON.stringify({ packageId: 'meitu-30', line: 'csrf', agree: true }),
    });
    expect(rNull.status).toBe(403);

    // Malformed Origin -> 403 (ต้องไม่ใช่ 500)
    const rBad = await t.req('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: '://not-a-valid-url' },
      body: JSON.stringify({ packageId: 'meitu-30', line: 'csrf', agree: true }),
    });
    expect(rBad.status).toBe(403);

    // Sec-Fetch-Site: cross-site -> 403
    const rSfs = await t.req('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' },
      body: JSON.stringify({ packageId: 'meitu-30', line: 'csrf', agree: true }),
    });
    expect(rSfs.status).toBe(403);

    // Cross-origin Referer เมื่อไม่มี Origin -> 403
    const rRef = await t.req('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Referer: 'https://phish.example/form' },
      body: JSON.stringify({ packageId: 'meitu-30', line: 'csrf', agree: true }),
    });
    expect(rRef.status).toBe(403);

    // ตรวจ security headers บน API ปกติ
    const okRes = await t.req('/api/packages');
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(okRes.headers.get('x-frame-options')).toBe('DENY');
    expect(okRes.headers.get('referrer-policy')).toBe('no-referrer');
    expect(okRes.headers.get('cache-control')).toBe('no-store');
    expect(okRes.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  });

  it('S2. AuthZ, Session Rotation & Brute-Force Rate Limit: ปิดตายทุก endpoint แอดมินและจำกัดการเดารหัส', async () => {
    const t = await setupTestEnv();
    const protectedEndpoints = [
      '/api/admin/me',
      '/api/admin/dashboard',
      '/api/admin/analytics',
      '/api/admin/stock',
      '/api/admin/orders',
      '/api/admin/orders/export',
      '/api/admin/coupons',
      '/api/admin/reviews',
      '/api/admin/audit',
      '/api/admin/settings',
    ];
    for (const ep of protectedEndpoints) {
      expect((await t.req(ep)).status).toBe(401);
      // คุกกี้ปลอมรูปแบบ 64 hex ก็ต้องโดน 401
      expect((await t.req(ep, { headers: { Cookie: `ellie_admin=${'a'.repeat(64)}` } })).status).toBe(401);
    }

    // ล็อกอินจริงแล้วเปลี่ยนรหัสผ่าน -> คุกกี้เก่าต้องใช้ไม่ได้ทันที
    const loginRes = await t.postJson('/api/admin/login', { email: 'admin@test.local', password: 'super-secret-admin-pw' });
    expect(loginRes.status).toBe(200);
    const oldCookie = loginRes.headers.get('set-cookie')!.split(';')[0];

    const chgRes = await t.req('/api/admin/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: oldCookie },
      body: JSON.stringify({ currentPassword: 'super-secret-admin-pw', newPassword: 'brand-new-strong-password-99' }),
    });
    expect(chgRes.status).toBe(200);
    const newCookie = chgRes.headers.get('set-cookie')!.split(';')[0];
    expect(newCookie).not.toBe(oldCookie);

    expect((await t.req('/api/admin/me', { headers: { Cookie: oldCookie } })).status).toBe(401);
    expect((await t.req('/api/admin/me', { headers: { Cookie: newCookie } })).status).toBe(200);

    // เดาอีเมล/รหัสผ่านผิดเกิน 5 ครั้ง -> 429 rate_limited
    for (let i = 0; i < 5; i++) {
      const r = await t.postJson('/api/admin/login', { email: 'victim@test.local', password: 'wrong-password' });
      expect(r.status).toBe(401);
    }
    const rLimited = await t.postJson('/api/admin/login', { email: 'victim@test.local', password: 'wrong-password' });
    expect(rLimited.status).toBe(429);
  });

  it('S3. SSRF, Secret Leakage & Production Mock Ban: กัน URL อันตราย และห้ามใช้ mock ใน production', async () => {
    const t = await setupTestEnv();
    const loginRes = await t.postJson('/api/admin/login', { email: 'admin@test.local', password: 'super-secret-admin-pw' });
    const cookie = loginRes.headers.get('set-cookie')!.split(';')[0];

    // พยายามใส่ URL SSRF แทน Discord Webhook -> 400
    for (const badUrl of [
      'https://169.254.169.254/latest/meta-data/',
      'https://evil.example/api/webhooks/123/abc',
      'http://discord.com/api/webhooks/123/abc',
      'https://discord.com/api/v9/users/@me',
    ]) {
      const r = await t.req('/api/admin/settings/notify', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ discordWebhook: badUrl }),
      });
      expect(r.status).toBe(400);
    }

    // Telegram token / chatId ผิดรูป -> 400
    expect(
      (
        await t.req('/api/admin/settings/notify', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({ telegramBotToken: '../../etc/passwd', telegramChatId: '123456' }),
        })
      ).status,
    ).toBe(400);

    // ใส่ Discord Webhook และ Slip API Key ที่ถูกต้อง -> ต้องเข้ารหัสใน DB และไม่รั่วกลับไปใน API
    const okNotify = await t.req('/api/admin/settings/notify', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ discordWebhook: 'https://discord.com/api/webhooks/123456789012345/AbCdEfGhIjKlMnOpQrStUvWxYz' }),
    });
    expect(okNotify.status).toBe(200);
    const adminCfgText = await okNotify.text();
    expect(adminCfgText).not.toContain('AbCdEfGhIjKlMnOpQrStUvWxYz');

    const pubSettingsText = await (await t.req('/api/settings')).text();
    expect(pubSettingsText).not.toContain('discord');
    expect(pubSettingsText).not.toContain('apiKey');

    // production environment ห้ามใช้ mock verifier เด็ดขาด
    const prodEnv = { ...t.env, ENVIRONMENT: 'production', SLIP_PROVIDER: 'mock' };
    expect(makeVerifier(prodEnv).name).toBe('manual');
    expect((await resolveVerifier(prodEnv, { provider: 'mock' })).name).toBe('manual');
    expect((await resolveVerifier(prodEnv, { provider: 'auto' })).name).toBe('manual');
  });

  it('S4. CSV Formula Injection, SQLi, File Polyglot, Price Tampering & Coupon Rate Limit', async () => {
    const t = await setupTestEnv();
    await t.addAccount('meitu-30', '088-000-0001', 'VAULT-PASS-1');
    const loginRes = await t.postJson('/api/admin/login', { email: 'admin@test.local', password: 'super-secret-admin-pw' });
    const cookie = loginRes.headers.get('set-cookie')!.split(';')[0];

    // 1) พยายามโกงราคาจากฝั่งลูกค้า (ส่ง price: 1) + ใส่สูตร Excel ในชื่อ LINE
    const oRes = await t.postJson('/api/orders', {
      packageId: 'meitu-30',
      price: 1,
      line: '=HYPERLINK("http://evil.tld","x")',
      agree: true,
    });
    expect(oRes.status).toBe(201);
    const o = (await oRes.json()) as any;
    expect(o.price).toBe(60); // ใช้ราคาจริงจาก DB เสมอ

    // Export CSV ต้อง escape สูตรขึ้นต้นด้วย ' ป้องกัน Formula Injection
    const csvText = await (await t.req('/api/admin/orders/export', { headers: { Cookie: cookie } })).text();
    expect(csvText).toContain(`"'=HYPERLINK(""http://evil.tld"",""x"")"`);

    // 2) SQL Injection ใน search / lookup ต้องไม่พังและไม่คืนข้อมูลทั้งหมด
    const sqliOrders = (await (await t.req(`/api/admin/orders?q=${encodeURIComponent("' OR '1'='1")}`, { headers: { Cookie: cookie } })).json()) as any[];
    expect(sqliOrders).toHaveLength(0);
    expect((await t.postJson('/api/orders/lookup', { code: "EL-AAAAAA' OR 1=1--", line: "' OR 1=1--" })).status).toBe(404);

    // 3) ไฟล์ HTML/JS ปลอม MIME เป็น image/png ต้องโดนจับด้วย magic bytes (415)
    const fakeImg = new File(['<script>alert(1)</script>'], 'slip.png', { type: 'image/png' });
    const fd = new FormData();
    fd.append('slip', fakeImg);
    expect((await t.req(`/api/orders/${o.token}/slip`, { method: 'POST', body: fd })).status).toBe(415);

    // 4) ออเดอร์ยังไม่จ่ายห้าม reveal / claim / review
    expect((await t.postJson(`/api/orders/${o.token}/reveal`, {})).status).toBe(409);
    expect((await t.postJson(`/api/orders/${o.token}/claim`, { reason: 'test' })).status).toBe(409);
    expect((await t.postJson(`/api/orders/${o.token}/review`, { rating: 5, comment: 'fake' })).status).toBe(409);

    // 5) จำกัดอัตราการเดาคูปอง (20 ครั้ง/15 นาที)
    for (let i = 0; i < 20; i++) {
      const r = await t.postJson('/api/coupons/preview', { code: `GUESS${i}`, items: [{ packageId: 'meitu-30', qty: 1 }] });
      expect(r.status).toBe(404);
    }
    const rRate = await t.postJson('/api/coupons/preview', { code: 'GUESS21', items: [{ packageId: 'meitu-30', qty: 1 }] });
    expect(rRate.status).toBe(429);
  });

  it('S5. PromptPay EMVCo CRC-16, Receiver Match & Housekeeping คืนสต็อกและสิทธิ์คูปองหมดอายุ', async () => {
    // 1) PromptPay EMVCo payload + exact amount
    const qr = buildPromptPayPayload('081-234-5678', 60);
    expect(qr).toBeTruthy();
    expect(qr).toContain('0066812345678');
    expect(qr).toContain('540560.00');
    expect(qr!.slice(-8, -4)).toBe('6304');
    expect(buildPromptPayPayload('12345', 60)).toBeNull();

    // 2) receiverMatches ต้องกันเลขสั้นผิดปกติ และจับคู่เลขปิดบังด้วย x จากท้ายได้แม่นยำ
    expect(receiverMatches('xxx-x-x6789-0', ['123-4-56789-0'])).toBe(true);
    expect(receiverMatches('xxx-x-x6789-x', ['123-4-56789-0'])).toBe(true);
    expect(receiverMatches('xxx-x-x9999-0', ['123-4-56789-0'])).toBe(false);
    expect(receiverMatches('xxx123', ['123'])).toBe(false);

    // 3) Housekeeping คืนทั้งบัญชีและสิทธิ์คูปองเมื่อออเดอร์หมดอายุ
    const t = await setupTestEnv();
    await t.addAccount('meitu-30', '088-111-2222', 'HK-PASS-1');
    const loginRes = await t.postJson('/api/admin/login', { email: 'admin@test.local', password: 'super-secret-admin-pw' });
    const cookie = loginRes.headers.get('set-cookie')!.split(';')[0];

    await t.req('/api/admin/coupons', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ code: 'HK10', type: 'fixed', value: 10, minOrder: 0, maxUses: 1, expiresDays: 30 }),
    });
    const oRes = await t.postJson('/api/orders', { packageId: 'meitu-30', line: 'abandoned', agree: true, couponCode: 'HK10' });
    expect(oRes.status).toBe(201);

    // ก้าวเวลาไปข้างหน้า 2 วันแล้วรัน housekeeping
    t.advance(2 * 86_400_000);
    await housekeeping({ env: t.env, now: t.now, verifier: makeVerifier(t.env) });

    // คูปองและบัญชีต้องถูกคืนพร้อมใช้งานใหม่ทันที
    const o2Res = await t.postJson('/api/orders', { packageId: 'meitu-30', line: 'next_buyer', agree: true, couponCode: 'HK10' });
    expect(o2Res.status).toBe(201);
    const o2 = (await o2Res.json()) as any;
    expect(o2.price).toBe(50);

    // ทดสอบแนบสลิปจริงผ่านครบวงจรหลังคืนสต็อก
    const fd = new FormData();
    fd.append('slip', fakePng(123));
    const slipRes = (await (await t.req(`/api/orders/${o2.token}/slip`, { method: 'POST', body: fd })).json()) as any;
    expect(slipRes.ok).toBe(true);
  });

  it('S6. SlipOK Free Adapter: แยก Branch ID จาก URL เต็ม และตัดสินรหัส 1012/1013/1014/success ถูกต้อง', async () => {
    expect(normalizeSlipOkBranchId('12345')).toBe('12345');
    expect(normalizeSlipOkBranchId('https://api.slipok.com/api/line/apikey/54321')).toBe('54321');
    expect(normalizeSlipOkBranchId('https://api.slipok.com/api/line/apikey/99887/')).toBe('99887');

    const origFetch = globalThis.fetch;
    try {
      let mockResp: any = { code: 1012, message: 'สลิปซ้ำ' };
      globalThis.fetch = vi.fn(async () => new Response(JSON.stringify(mockResp), { status: 400 })) as any;

      const v = slipOkVerifier('SLIPOK-TEST-KEY', 'https://api.slipok.com/api/line/apikey/54321');
      const baseIn = { image: new Uint8Array([1, 2, 3]), contentType: 'image/png', expectedAmount: 60, configuredReceiver: '', now: Date.now() };

      const rDup = await v.verify(baseIn);
      expect(rDup).toMatchObject({ kind: 'rejected', failedAt: 1 });

      mockResp = { code: 1014, message: 'บัญชีผู้รับไม่ตรง' };
      const rRecv = await v.verify(baseIn);
      expect(rRecv).toMatchObject({ kind: 'rejected', failedAt: 2 });

      // กรณี 1014 แต่ SlipOK คืนข้อมูลสลิปจริง (เช่น โอนเข้าพร้อมเพย์ที่ตั้งในเว็บแต่ยังไม่ได้ผูกใน SlipOK) -> ส่งต่อให้ระบบเราเทียบเอง
      mockResp = {
        code: 1014,
        message: 'บัญชีผู้รับไม่ตรงกับบัญชีหลักของร้าน',
        data: {
          transRef: 'REF-PP-5576',
          amount: 60,
          transTimestamp: new Date(baseIn.now).toISOString(),
          receiver: { proxy: { type: 'MSISDN', value: 'xxx-xxx-5576' }, account: { value: '' } },
        },
      };
      const rRecvProxy = await v.verify(baseIn);
      expect(rRecvProxy.kind).toBe('ok');
      if (rRecvProxy.kind === 'ok') {
        expect(rRecvProxy.data.receiverAccount).toBe('xxx-xxx-5576');
        expect(rRecvProxy.data.receiverVerifiedByProvider).toBe(false);
        expect(receiverMatches(rRecvProxy.data.receiverAccount, ['081-234-5576'])).toBe(true);
        expect(receiverMatches(rRecvProxy.data.receiverAccount, ['081-234-9999'])).toBe(false);
      }

      mockResp = { code: 1013, message: 'ยอดไม่ตรง' };
      const rAmt = await v.verify(baseIn);
      expect(rAmt).toMatchObject({ kind: 'rejected', failedAt: 3 });

      globalThis.fetch = vi.fn(async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: {
              transRef: '20261129ABC123',
              amount: 60,
              transTimestamp: new Date(baseIn.now).toISOString(),
              receiver: { account: { value: 'xxx-x-xx89-x' }, displayName: 'ELLIE' },
            },
          }),
          { status: 200 },
        ),
      ) as any;
      const rOk = await v.verify(baseIn);
      expect(rOk.kind).toBe('ok');
      if (rOk.kind === 'ok') {
        expect(rOk.data.transRef).toBe('20261129ABC123');
        expect(rOk.data.receiverVerifiedByProvider).toBe(true);
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('S7. Anti-Lockout Login Rate Limit, Password Change Rate Limit & Production Headerless CSRF Guard', async () => {
    const t = await setupTestEnv();

    // 1) ผู้โจมตีจาก IP หนึ่งยิงรหัสผิด 5 ครั้งใส่อีเมลเจ้าของร้าน -> IP ผู้โจมตีโดน 429 แต่เจ้าของร้านจาก IP อื่นยังล็อกอินได้
    for (let i = 0; i < 5; i++) {
      const r = await t.postJson(
        '/api/admin/login',
        { email: 'admin@test.local', password: 'wrong-password' },
        { 'cf-connecting-ip': '198.51.100.9' },
      );
      expect(r.status).toBe(401);
    }
    const attackerBlocked = await t.postJson(
      '/api/admin/login',
      { email: 'admin@test.local', password: 'wrong-password' },
      { 'cf-connecting-ip': '198.51.100.9' },
    );
    expect(attackerBlocked.status).toBe(429);

    const ownerLogin = await t.postJson(
      '/api/admin/login',
      { email: 'admin@test.local', password: 'super-secret-admin-pw' },
      { 'cf-connecting-ip': '203.0.113.5' },
    );
    expect(ownerLogin.status).toBe(200);
    const cookie = ownerLogin.headers.get('set-cookie')!.split(';')[0];

    // 2) เดา currentPassword ผิดเกิน 5 ครั้งบน /api/admin/password -> 429
    for (let i = 0; i < 5; i++) {
      const r = await t.req('/api/admin/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ currentPassword: 'bad-current-pw', newPassword: 'new-strong-password-123' }),
      });
      expect(r.status).toBe(401);
    }
    const pwLimited = await t.req('/api/admin/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ currentPassword: 'bad-current-pw', newPassword: 'new-strong-password-123' }),
    });
    expect(pwLimited.status).toBe(429);

    // 3) ใน production คำขอ POST ที่ไม่มี Origin, Referer, Sec-Fetch-Site และไม่มี X-Requested-With ต้องโดน 403
    const prodEnv = { ...t.env, ENVIRONMENT: 'production' };
    const noHdr = await t.app.fetch(
      new Request('https://svip-ellie.example/api/coupons/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'ABC', items: [] }),
      }),
      prodEnv,
    );
    expect(noHdr.status).toBe(403);

    const withCustomHdr = await t.app.fetch(
      new Request('https://svip-ellie.example/api/coupons/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'svip-ellie' },
        body: JSON.stringify({ code: 'ABC', items: [] }),
      }),
      prodEnv,
    );
    expect(withCustomHdr.status).toBe(400); // ผ่าน CSRF เข้าถึง business logic
  });
});
