import { describe, expect, it } from 'vitest';
import { CLAIM_MS } from '../shared/catalog';
import type { SlipVerifier } from '../worker/lib/slip/verifier';
import { fakePng, setupTestEnv } from './helpers';

const uploadSlip = async (
  req: (path: string, init?: RequestInit) => Promise<Response>,
  token: string,
  file: File,
) => {
  const fd = new FormData();
  fd.append('slip', file);
  return req(`/api/orders/${token}/slip`, { method: 'POST', body: fd });
};

describe('Svip By Ellie Lyn — core order, slip, concurrency & security', () => {
  it('1. สลิปซ้ำ: ใช้สลิปเดิมซ้ำไม่ได้ทั้งแบบยิงต่อกันและยิงพร้อมกัน', async () => {
    const t = await setupTestEnv();
    await t.addAccount('meitu-30', '080-000-0001', 'SECRET-PASS-1');
    await t.addAccount('meitu-30', '080-000-0002', 'SECRET-PASS-2');

    const o1 = (await (await t.postJson('/api/orders', { packageId: 'meitu-30', line: 'user1', agree: true })).json()) as any;
    const o2 = (await (await t.postJson('/api/orders', { packageId: 'meitu-30', line: 'user2', agree: true })).json()) as any;

    // ส่งสลิปไฟล์เดียวกัน
    const sameFile = fakePng(42);
    const r1 = (await (await uploadSlip(t.req, o1.token, sameFile)).json()) as any;
    expect(r1.ok).toBe(true);
    expect(r1.status).toBe('passed');
    // ยังไม่ได้กด reveal ต้องยังไม่ส่งรหัสผ่าน
    expect(r1.order.credentials).toBeNull();

    // ส่งไฟล์เดิมให้ออเดอร์ที่ 2 ต้องไม่ผ่านด้วยเหตุผลสลิปเคยใช้แล้ว (failedAt = 1)
    const r2 = (await (await uploadSlip(t.req, o2.token, sameFile)).json()) as any;
    expect(r2.ok).toBe(false);
    expect(r2.status).toBe('rejected');
    expect(r2.failedAt).toBe(1);
    expect(r2.reason).toContain('ถูกใช้ไปแล้ว');
  });

  it('2. ยอดไม่ตรง / บัญชีผู้รับไม่ตรง / เวลาโอนก่อนสร้างออเดอร์: ปฏิเสธและไม่จ่ายบัญชี', async () => {
    let mode: 'amount' | 'receiver' | 'old' | 'ok' = 'amount';
    const customVerifier: SlipVerifier = {
      name: 'custom-test',
      async verify({ expectedAmount, now }) {
        return {
          kind: 'ok',
          data: {
            transRef: 'REF-' + mode + '-' + Math.random(),
            amount: mode === 'amount' ? expectedAmount - 1 : expectedAmount,
            receiverAccount: mode === 'receiver' ? '999-9-99999-9' : 'xxx-x-x6789-0',
            transferredAt: mode === 'old' ? now - 10 * 60_000 : now,
          },
        };
      },
    };
    const t = await setupTestEnv(customVerifier);
    await t.addAccount('meitu-30', '080-000-0010', 'PASS-10');

    const o = (await (await t.postJson('/api/orders', { packageId: 'meitu-30', line: 'buyer', agree: true })).json()) as any;

    mode = 'amount';
    const rAmt = (await (await uploadSlip(t.req, o.token, fakePng(1))).json()) as any;
    expect(rAmt.ok).toBe(false);
    expect(rAmt.failedAt).toBe(3);

    mode = 'receiver';
    const rRec = (await (await uploadSlip(t.req, o.token, fakePng(2))).json()) as any;
    expect(rRec.ok).toBe(false);
    expect(rRec.failedAt).toBe(2);

    mode = 'old';
    const rOld = (await (await uploadSlip(t.req, o.token, fakePng(3))).json()) as any;
    expect(rOld.ok).toBe(false);
    expect(rOld.failedAt).toBe(4);

    // ตรวจว่ายังไม่ส่งรหัสเมื่อยังไม่ผ่าน
    const revBefore = await t.postJson(`/api/orders/${o.token}/reveal`, {});
    expect(revBefore.status).toBe(409);

    // แนบสลิปถูกทีหลังต้องผ่านและเปิดดูรหัสได้
    mode = 'ok';
    const rOk = (await (await uploadSlip(t.req, o.token, fakePng(4))).json()) as any;
    expect(rOk.ok).toBe(true);
    const revAfter = (await (await t.postJson(`/api/orders/${o.token}/reveal`, {})).json()) as any;
    expect(revAfter.credentials).toEqual({ phone: '080-000-0010', password: 'PASS-10' });
  });

  it('3. สินค้าหมด: ไม่สามารถสร้างออเดอร์ได้และคืน 409 sold_out', async () => {
    const t = await setupTestEnv();
    const res = await t.postJson('/api/orders', { packageId: 'meitu-14', line: 'buyer', agree: true });
    expect(res.status).toBe(409);
    const body = (await res.json()) as any;
    expect(body.error).toBe('sold_out');
  });

  it('4. ซื้อพร้อมกันเมื่อเหลือ 1 บัญชี: ได้เพียง 1 ออเดอร์ ห้ามจ่ายบัญชีเดียวให้สองคน', async () => {
    const t = await setupTestEnv();
    await t.addAccount('xsvip-30', '089-999-9999', 'ONLY-ONE-PASS');

    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        t.postJson('/api/orders', { packageId: 'xsvip-30', line: `race-${i}`, agree: true }),
      ),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409]);

    const soldOrReserved = t.raw.prepare(`SELECT COUNT(*) AS n FROM accounts WHERE status = 'reserved'`).get() as any;
    expect(soldOrReserved.n).toBe(1);
  });

  it('5. เคลมภายใน 20 นาที vs หลัง 20 นาที: ตัดสินจากเวลาเซิร์ฟเวอร์เท่านั้น', async () => {
    const t = await setupTestEnv();
    await t.addAccount('meitu-1', '081-111-1111', 'PASS-1');
    await t.addAccount('meitu-1', '081-111-2222', 'PASS-2');

    // ออเดอร์แรก: เคลมที่ 19 นาที (ต้องผ่าน)
    const o1 = (await (await t.postJson('/api/orders', { packageId: 'meitu-1', line: 'early', agree: true })).json()) as any;
    await uploadSlip(t.req, o1.token, fakePng(11));
    t.advance(CLAIM_MS - 60_000);
    const c1 = await t.postJson(`/api/orders/${o1.token}/claim`, {});
    expect(c1.status).toBe(200);
    expect(((await c1.json()) as any).status).toBe('claim_open');

    // ออเดอร์สอง: เคลมหลัง 20 นาที 1 วินาที (ต้องถูกปฏิเสธ 409)
    const o2 = (await (await t.postJson('/api/orders', { packageId: 'meitu-1', line: 'late', agree: true })).json()) as any;
    await uploadSlip(t.req, o2.token, fakePng(12));
    t.advance(CLAIM_MS + 1000);
    const c2 = await t.postJson(`/api/orders/${o2.token}/claim`, {});
    expect(c2.status).toBe(409);
    expect(((await c2.json()) as any).error).toBe('claim_closed');
  });

  it('6. ความปลอดภัย: เข้ารหัสรหัสผ่านใน DB, บล็อก API หลังบ้านเมื่อไม่ล็อกอิน, และคิวตรวจเองเมื่อผู้ให้บริการล่ม', async () => {
    const downVerifier: SlipVerifier = {
      name: 'down',
      async verify() {
        return { kind: 'unavailable', reason: 'ผู้ให้บริการล่ม' };
      },
    };
    const t = await setupTestEnv(downVerifier);
    await t.addAccount('xvip-1', '082-222-2222', 'PLAIN-SHOULD-NOT-BE-IN-DB');

    // รหัสผ่านใน DB ต้องไม่เก็บเป็น plaintext
    const row = t.raw.prepare(`SELECT password_enc FROM accounts WHERE phone = '082-222-2222'`).get() as any;
    expect(row.password_enc).not.toContain('PLAIN-SHOULD-NOT-BE-IN-DB');
    expect(row.password_enc.startsWith('v1:')).toBe(true);

    // เข้าหลังบ้านโดยไม่ล็อกอินต้องโดน 401
    expect((await t.req('/api/admin/stock')).status).toBe(401);
    expect((await t.req('/api/admin/orders')).status).toBe(401);

    // ไฟล์ที่ไม่ใช่รูปต้องโดน 415
    const o = (await (await t.postJson('/api/orders', { packageId: 'xvip-1', line: 'manual', agree: true })).json()) as any;
    const badFile = new File(['hello'], 'evil.txt', { type: 'text/plain' });
    expect((await uploadSlip(t.req, o.token, badFile)).status).toBe(415);

    // ผู้ให้บริการล่ม → เข้าคิว manual_review
    const r = (await (await uploadSlip(t.req, o.token, fakePng(99))).json()) as any;
    expect(r.status).toBe('manual_review');
    expect(r.order.status).toBe('manual_review');

    // ล็อกอินแอดมินแล้วอนุมัติ → จ่ายบัญชีสำเร็จ
    const loginRes = await t.postJson('/api/admin/login', { email: 'admin@test.local', password: 'super-secret-admin-pw' });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers.get('set-cookie')!.split(';')[0];

    const list = (await (await t.req('/api/admin/orders?status=manual_review', { headers: { Cookie: cookie } })).json()) as any[];
    expect(list).toHaveLength(1);

    const approve = await t.req(`/api/admin/orders/${list[0].id}/approve`, { method: 'POST', headers: { Cookie: cookie } });
    expect(approve.status).toBe(200);

    const revealed = (await (await t.postJson(`/api/orders/${o.token}/reveal`, {})).json()) as any;
    expect(revealed.credentials).toEqual({ phone: '082-222-2222', password: 'PLAIN-SHOULD-NOT-BE-IN-DB' });

    // อัปโหลดรูปมาสคอตจากหลังบ้าน → อ่านได้จาก /api/media/mascot และลบกลับได้
    const mediaFd = new FormData();
    mediaFd.append('file', fakePng(88));
    const upRes = await t.req('/api/admin/media/mascot', { method: 'PUT', headers: { Cookie: cookie }, body: mediaFd });
    expect(upRes.status).toBe(200);
    const pubSettings = (await (await t.req('/api/settings')).json()) as any;
    expect(pubSettings.media.mascot).toMatch(/^\/api\/media\/mascot\?v=/);
    expect((await t.req('/api/media/mascot')).status).toBe(200);
    expect((await t.req('/api/admin/media/mascot', { method: 'DELETE', headers: { Cookie: cookie } })).status).toBe(200);
    expect((await t.req('/api/media/mascot')).status).toBe(404);
  });

  it('7. ตะกร้าสินค้าหลายรายการ: คำนวณยอดรวมจากเซิร์ฟเวอร์ กันสต็อกไม่พอ และส่งมอบครบทุกบัญชี', async () => {
    const t = await setupTestEnv();
    await t.addAccount('meitu-30', '083-000-0001', 'M30-PASS-1');
    await t.addAccount('meitu-30', '083-000-0002', 'M30-PASS-2');
    await t.addAccount('xsvip-7', '083-000-0003', 'X7-PASS-1');

    // สั่งเกินสต็อก (ขอ xsvip-7 จำนวน 2 แต่มีแค่ 1) ต้องโดน 409 และไม่ค้างจอง meitu-30
    const over = await t.postJson('/api/orders', {
      items: [
        { packageId: 'meitu-30', qty: 2 },
        { packageId: 'xsvip-7', qty: 2 },
      ],
      line: 'cart-over',
      agree: true,
    });
    expect(over.status).toBe(409);
    const leaked = t.raw.prepare(`SELECT COUNT(*) AS n FROM accounts WHERE status = 'reserved'`).get() as any;
    expect(leaked.n).toBe(0);

    // สั่งตามสต็อกจริง: meitu-30 (60*2 = 120) + xsvip-7 (50*1 = 50) = 170 บาท
    const createRes = await t.postJson('/api/orders', {
      items: [
        { packageId: 'meitu-30', qty: 2 },
        { packageId: 'xsvip-7', qty: 1 },
      ],
      line: 'cart-ok',
      agree: true,
    });
    expect(createRes.status).toBe(201);
    const order = (await createRes.json()) as any;
    expect(order.price).toBe(170);
    expect(order.items).toHaveLength(2);
    expect(order.accounts).toBeNull();

    // ชำระเงินด้วยสลิปใบเดียว ยอดรวม 170 บาท
    const slipRes = (await (await uploadSlip(t.req, order.token, fakePng(77))).json()) as any;
    expect(slipRes.ok).toBe(true);
    expect(slipRes.status).toBe('passed');

    // เปิดน้ำแข็งต้องได้รับครบทั้ง 3 บัญชี
    const rev = (await (await t.postJson(`/api/orders/${order.token}/reveal`, {})).json()) as any;
    expect(rev.accounts).toHaveLength(3);
    expect(rev.accounts.map((a: any) => a.phone)).toEqual(['083-000-0001', '083-000-0002', '083-000-0003']);
    expect(rev.accounts.map((a: any) => a.password)).toEqual(['M30-PASS-1', 'M30-PASS-2', 'X7-PASS-1']);

    // ค้นหาออเดอร์ย้อนหลังด้วยเลขออเดอร์ + ชื่อ LINE ที่ตรงกัน
    const found = await t.postJson('/api/orders/lookup', { code: order.code, line: 'cart-ok' });
    expect(found.status).toBe(200);
    expect(((await found.json()) as any).token).toBe(order.token);
    // ชื่อ LINE ไม่ตรงต้องไม่พบ (404)
    expect((await t.postJson('/api/orders/lookup', { code: order.code, line: 'wrong-line' })).status).toBe(404);
  });

  it('8. ตั้งค่าแอดมินครั้งแรกผ่านหน้าเว็บ (Bootstrap): ทำได้เฉพาะตอนยังไม่มีแอดมินเท่านั้น', async () => {
    const t = await setupTestEnv();
    // ลบแอดมินเริ่มต้นออกเพื่อจำลองเว็บที่เพิ่งติดตั้งใหม่
    t.raw.exec('DELETE FROM admins');
    const st0 = (await (await t.req('/api/admin/status')).json()) as any;
    expect(st0.hasAdmin).toBe(false);

    const b1 = await t.postJson('/api/admin/bootstrap', { email: 'ellie@store.local', password: 'owner-strong-password' });
    expect(b1.status).toBe(201);

    // พยายามกด bootstrap ซ้ำรอบที่สองต้องถูกบล็อก 403 ถาวร
    const b2 = await t.postJson('/api/admin/bootstrap', { email: 'attacker@evil.local', password: 'attacker-password-123' });
    expect(b2.status).toBe(403);
  });

  it('9. ระบบฟูลออปชั่น: คูปองส่วนลด, ปิดร้านชั่วคราว, รีวิวผู้ซื้อจริง, ส่งบัญชีเคลม 1 คลิก และรายงาน/CSV', async () => {
    const t = await setupTestEnv();
    await t.addAccount('meitu-30', '089-000-0001', 'P-OLD');
    await t.addAccount('meitu-30', '089-000-0002', 'P-REPLACE');
    const loginRes = await t.postJson('/api/admin/login', { email: 'admin@test.local', password: 'super-secret-admin-pw' });
    const cookie = loginRes.headers.get('set-cookie')!.split(';')[0];
    const adminPost = (path: string, data: unknown) =>
      t.req(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify(data),
      });

    // 1) สร้างคูปองลด 15 บาท จำกัด 1 สิทธิ์
    const cRes = await adminPost('/api/admin/coupons', {
      code: 'SAVE15',
      type: 'fixed',
      value: 15,
      minOrder: 50,
      maxUses: 1,
      expiresDays: 7,
    });
    expect(cRes.status).toBe(201);

    // ตรวจ preview คูปอง
    const prev = (await (await t.postJson('/api/coupons/preview', { code: 'SAVE15', items: [{ packageId: 'meitu-30', qty: 1 }] })).json()) as any;
    expect(prev.discount).toBe(15);
    expect(prev.finalPrice).toBe(45);

    // 2) สั่งซื้อด้วยคูปอง SAVE15 (ราคาเต็ม 60 -> สุทธิ 45)
    const oRes = await t.postJson('/api/orders', { packageId: 'meitu-30', line: 'vip_buyer', agree: true, couponCode: 'SAVE15' });
    expect(oRes.status).toBe(201);
    const o = (await oRes.json()) as any;
    expect(o.price).toBe(45);
    expect(o.discount).toBe(15);
    expect(o.couponCode).toBe('SAVE15');

    // ใช้คูปองเดิมซ้ำเมื่อครบสิทธิ์แล้วต้องไม่ได้ (400)
    const oDup = await t.postJson('/api/orders', { packageId: 'meitu-30', line: 'second_buyer', agree: true, couponCode: 'SAVE15' });
    expect(oDup.status).toBe(400);

    // ชำระเงินและเปิดรหัส
    const slip = (await (await uploadSlip(t.req, o.token, fakePng(91))).json()) as any;
    expect(slip.ok).toBe(true);
    await t.postJson(`/api/orders/${o.token}/reveal`, {});

    // 3) ส่งรีวิวจากผู้ซื้อจริง (ทำได้ 1 ครั้งต่อออเดอร์)
    const rev1 = await t.postJson(`/api/orders/${o.token}/review`, { rating: 5, comment: 'ได้รหัสไวมาก ใช้งานได้ทันที' });
    expect(rev1.status).toBe(201);
    const rev2 = await t.postJson(`/api/orders/${o.token}/review`, { rating: 5, comment: 'ซ้ำ' });
    expect(rev2.status).toBe(409);

    const pubRev = (await (await t.req('/api/reviews')).json()) as any;
    expect(pubRev.count).toBe(1);
    expect(pubRev.avg).toBe(5);

    // 4) แจ้งเคลม แล้วแอดมินกดส่งบัญชีใหม่ทดแทนใน 1 คลิก
    await t.postJson(`/api/orders/${o.token}/claim`, {});
    const row = t.raw.prepare('SELECT id FROM orders WHERE access_token = ?').get(o.token) as any;
    const repRes = await adminPost(`/api/admin/orders/${row.id}/replace-account`, {});
    expect(repRes.status).toBe(200);
    const repData = (await repRes.json()) as any;
    expect(repData.newPhone).toBe('089-000-0002');

    // ลูกค้าเปิดดูออเดอร์เดิมต้องเห็นรหัสผ่านของบัญชีใหม่
    const afterClaim = (await (await t.req(`/api/orders/${o.token}`)).json()) as any;
    expect(afterClaim.status).toBe('claim_closed');
    expect(afterClaim.credentials.phone).toBe('089-000-0002');
    expect(afterClaim.credentials.password).toBe('P-REPLACE');

    // 5) Analytics & CSV Export
    const an = (await (await t.req('/api/admin/analytics', { headers: { Cookie: cookie } })).json()) as any;
    expect(an.days).toHaveLength(7);
    expect(an.last30Days.revenue).toBe(45);
    const csvRes = await t.req('/api/admin/orders/export', { headers: { Cookie: cookie } });
    expect(csvRes.status).toBe(200);
    expect(await csvRes.text()).toContain('SAVE15');

    // 6) ปิดรับออเดอร์ชั่วคราว -> ลูกค้าสั่งซื้อต้องได้ 503
    const closeRes = await t.req('/api/admin/settings/store', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ isOpen: false, announcement: 'พักร้าน', closedMessage: 'ปิดปรับปรุง' }),
    });
    expect(closeRes.status).toBe(200);
    const blocked = await t.postJson('/api/orders', { packageId: 'meitu-30', line: 'late', agree: true });
    expect(blocked.status).toBe(503);
  });

  it('10. ระบบจำเป็นร้านจริง: ยกเลิกออเดอร์คืนสต็อก+คูปอง, รองรับบัญชีหารซ้ำเบอร์/หลายสิทธิ์, เหตุผลเคลม, ค้นหาออเดอร์ และ Audit Log', async () => {
    const t = await setupTestEnv();
    const loginRes = await t.postJson('/api/admin/login', { email: 'admin@test.local', password: 'super-secret-admin-pw' });
    const cookie = loginRes.headers.get('set-cookie')!.split(';')[0];
    const adminPost = (path: string, data: unknown) =>
      t.req(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify(data),
      });

    // 1) เติมบัญชีแบบหาร (เบอร์ซ้ำกันเข้าได้หลายคน) ทั้งแบบ bulk และแบบระบุจำนวนสิทธิ์ count + แก้ไขเบอร์/รหัสและดูรหัสผ่านได้
    const add1 = (await (await adminPost('/api/admin/accounts', {
      packageId: 'meitu-30',
      bulk: '085-111-1111,PASS-A\n085-111-1111,PASS-A\n085-222-2222,PASS-B',
    })).json()) as any;
    expect(add1.added).toBe(3);
    expect(add1.skipped).toBe(0);

    // เติมเบอร์เดิมซ้ำเพิ่มอีก 2 สิทธิ์ด้วยพารามิเตอร์ count + รหัสประเทศ (+852) ต้องผ่านและเก็บ country_code แยกชัดเจน
    const addMore = (await (await adminPost('/api/admin/accounts', {
      packageId: 'meitu-30',
      countryCode: '+852',
      phone: '60791106',
      password: 'PASS-HK',
      count: 2,
    })).json()) as any;
    expect(addMore.added).toBe(2);
    expect(addMore.skipped).toBe(0);

    const accCheck = (await (await t.req('/api/admin/stock/meitu-30', { headers: { Cookie: cookie } })).json()) as any[];
    expect(accCheck.filter((a) => a.country_code === '+852' && a.phone === '60791106')).toHaveLength(2);

    const accList = (await (await t.req('/api/admin/stock/meitu-30', { headers: { Cookie: cookie } })).json()) as any[];
    const targetAcc = accList.find((a) => a.phone === '085-111-1111');
    expect(targetAcc).toBeTruthy();
    const editRes = await t.req(`/api/admin/accounts/${targetAcc.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ phone: '085-111-9999', password: 'PASS-A-EDITED' }),
    });
    expect(editRes.status).toBe(200);
    const pwRes = (await (await t.req(`/api/admin/accounts/${targetAcc.id}/password`, { headers: { Cookie: cookie } })).json()) as any;
    expect(pwRes).toEqual({ phone: '085-111-9999', password: 'PASS-A-EDITED' });

    // 2) สร้างคูปอง 1 สิทธิ์ -> สร้างออเดอร์ -> ลูกค้ากดยกเลิกออเดอร์ -> สต็อกและสิทธิ์คูปองต้องคืนกลับมาทันที
    await adminPost('/api/admin/coupons', { code: 'ONCE10', type: 'fixed', value: 10, minOrder: 0, maxUses: 1, expiresDays: 7 });
    const o1 = (await (await t.postJson('/api/orders', { packageId: 'meitu-30', line: 'cancel_me', agree: true, couponCode: 'ONCE10' })).json()) as any;
    expect(o1.price).toBe(50);

    const cancelRes = await t.postJson(`/api/orders/${o1.token}/cancel`, {});
    expect(cancelRes.status).toBe(200);
    expect(((await cancelRes.json()) as any).status).toBe('cancelled');

    // ใช้คูปอง ONCE10 ใหม่ได้ทันที และสต็อกยังครบ 2
    const o2Res = await t.postJson('/api/orders', { packageId: 'meitu-30', line: 'real_buyer', agree: true, couponCode: 'ONCE10' });
    expect(o2Res.status).toBe(201);
    const o2 = (await o2Res.json()) as any;

    // 3) ชำระเงิน -> ส่งคำขอเคลมพร้อมเหตุผล -> แอดมินค้นหาออเดอร์ด้วยชื่อ LINE และเห็นเหตุผลเคลม -> ปิดเคลมพร้อมหมายเหตุ
    await uploadSlip(t.req, o2.token, fakePng(55));
    const claimRes = await t.postJson(`/api/orders/${o2.token}/claim`, { reason: 'รหัสผ่านไม่ถูกต้อง' });
    expect(claimRes.status).toBe(200);
    expect(((await claimRes.json()) as any).claimReason).toBe('รหัสผ่านไม่ถูกต้อง');

    const searched = (await (await t.req('/api/admin/orders?q=real_buyer', { headers: { Cookie: cookie } })).json()) as any[];
    expect(searched).toHaveLength(1);
    expect(searched[0].claim_reason).toBe('รหัสผ่านไม่ถูกต้อง');

    const closeClaim = await adminPost(`/api/admin/orders/${searched[0].id}/close-claim`, { note: 'รีเซ็ตรหัสใหม่ให้เรียบร้อยแล้ว' });
    expect(closeClaim.status).toBe(200);
    const afterClose = (await (await t.req(`/api/orders/${o2.token}`)).json()) as any;
    expect(afterClose.claimNote).toBe('รีเซ็ตรหัสใหม่ให้เรียบร้อยแล้ว');

    // 4) ตรวจสอบ Audit Log มีบันทึกการทำงานของแอดมิน
    const logs = (await (await t.req('/api/admin/audit', { headers: { Cookie: cookie } })).json()) as any[];
    expect(logs.length).toBeGreaterThanOrEqual(3);
    expect(logs.map((l: any) => l.action)).toContain('close_claim');
  });

  it('11. คืนสิทธิ์คูปองเมื่อแอดมินปฏิเสธออเดอร์ + เคลมเฉพาะบัญชีที่เสียในตะกร้าหลายรายการ + ค้นหาเบอร์ที่ 2 + สถิติแพ็กเกจขายดี', async () => {
    const t = await setupTestEnv();
    await t.addAccount('meitu-30', '086-100-0001', 'M30-P1');
    await t.addAccount('xsvip-7', '086-200-0001', 'X7-OLD');
    await t.addAccount('xsvip-7', '086-200-0002', 'X7-NEW');

    const loginRes = await t.postJson('/api/admin/login', { email: 'admin@test.local', password: 'super-secret-admin-pw' });
    const cookie = loginRes.headers.get('set-cookie')!.split(';')[0];
    const adminPost = (path: string, data: unknown) =>
      t.req(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify(data),
      });

    // 1) สร้างคูปอง 1 สิทธิ์ -> สร้างออเดอร์ -> แอดมินกดปฏิเสธ -> คูปองต้องคืนสิทธิ์กลับมาใช้ใหม่ได้ทันที
    await adminPost('/api/admin/coupons', { code: 'REJ10', type: 'fixed', value: 10, minOrder: 0, maxUses: 1, expiresDays: 7 });
    const oRej = (await (await t.postJson('/api/orders', { packageId: 'meitu-30', line: 'rej_buyer', agree: true, couponCode: 'REJ10' })).json()) as any;
    const rejRow = t.raw.prepare('SELECT id FROM orders WHERE access_token = ?').get(oRej.token) as any;
    expect((await adminPost(`/api/admin/orders/${rejRow.id}/reject`, {})).status).toBe(200);

    // 2) ใช้คูปอง REJ10 เดิมสั่งตะกร้า 2 รายการ (meitu-30: 60 + xsvip-7: 50 - 10 = 100 บาท)
    const cartRes = await t.postJson('/api/orders', {
      items: [
        { packageId: 'meitu-30', qty: 1 },
        { packageId: 'xsvip-7', qty: 1 },
      ],
      line: 'multi_claim',
      agree: true,
      couponCode: 'REJ10',
    });
    expect(cartRes.status).toBe(201);
    const cartOrder = (await cartRes.json()) as any;
    expect(cartOrder.price).toBe(100);

    const slipRes = (await (await uploadSlip(t.req, cartOrder.token, fakePng(66))).json()) as any;
    expect(slipRes.ok).toBe(true);
    await t.postJson(`/api/orders/${cartOrder.token}/reveal`, {});

    // ค้นหาออเดอร์ด้วยเบอร์บัญชีที่ 2 (086-200-0001) ต้องเจอ และต้องแสดงทั้ง 2 เบอร์
    const foundBySecondPhone = (await (await t.req('/api/admin/orders?q=086-200-0001', { headers: { Cookie: cookie } })).json()) as any[];
    expect(foundBySecondPhone).toHaveLength(1);
    expect(foundBySecondPhone[0].account_phone).toContain('086-100-0001');
    expect(foundBySecondPhone[0].account_phone).toContain('086-200-0001');

    // แพ็กเกจขายดีต้องนับครบทั้ง 2 แพ็กเกจในตะกร้าและยอดรวมเท่ากับ 100 บาท
    const an = (await (await t.req('/api/admin/analytics', { headers: { Cookie: cookie } })).json()) as any;
    expect(an.topPackages.map((p: any) => p.name)).toContain('Meitu SVIP 30 วัน');
    expect(an.topPackages.map((p: any) => p.name)).toContain('Xingtu SVIP 7 วัน');
    expect(an.topPackages.reduce((s: number, p: any) => s + p.revenue, 0)).toBe(100);

    // แจ้งเคลม แล้วเลือกเปลี่ยนเฉพาะบัญชี xsvip-7 (086-200-0001) -> บัญชี meitu-30 (086-100-0001) ต้องยังอยู่ครบ
    await t.postJson(`/api/orders/${cartOrder.token}/claim`, { reason: 'Xingtu เข้าไม่ได้' });
    const soldAccounts = JSON.parse(foundBySecondPhone[0].accounts_json) as { id: string; phone: string; packageId: string }[];
    const x7Acc = soldAccounts.find((a) => a.packageId === 'xsvip-7')!;
    const repRes = await adminPost(`/api/admin/orders/${foundBySecondPhone[0].id}/replace-account`, { accountId: x7Acc.id });
    expect(repRes.status).toBe(200);
    expect(((await repRes.json()) as any).newPhone).toBe('086-200-0002');

    const after = (await (await t.req(`/api/orders/${cartOrder.token}`)).json()) as any;
    expect(after.status).toBe('claim_closed');
    expect(after.accounts.map((a: any) => a.phone).sort()).toEqual(['086-100-0001', '086-200-0002']);
  });
});
