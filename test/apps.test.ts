import { describe, expect, it } from 'vitest';
import { fakePng, setupTestEnv } from './helpers';

async function loginCookie(t: Awaited<ReturnType<typeof setupTestEnv>>) {
  const res = await t.postJson('/api/admin/login', { email: 'admin@test.local', password: 'super-secret-admin-pw' });
  expect(res.status).toBe(200);
  const setCookie = res.headers.get('set-cookie') ?? '';
  return setCookie.split(';')[0];
}

function adminJson(
  t: Awaited<ReturnType<typeof setupTestEnv>>,
  cookie: string,
  path: string,
  method: string,
  data?: unknown,
) {
  return t.req(path, {
    method,
    headers: {
      Cookie: cookie,
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: data !== undefined ? JSON.stringify(data) : undefined,
  });
}

describe('Dynamic Apps & Per-App Editor — CRUD, Icons, Packages, Storefront & Orders', () => {
  it('1. สร้างแอปใหม่ + อัปโหลดไอคอน + แก้ไขข้อมูลรายแอป + เพิ่มแพ็กเกจ + เติมสต็อก + ลูกค้าซื้อสำเร็จครบวงจร', async () => {
    const t = await setupTestEnv();
    const cookie = await loginCookie(t);

    // 1) สร้างแอปใหม่พร้อมแพ็กเกจเริ่มต้น
    const createRes = await adminJson(t, cookie, '/api/admin/apps', 'POST', {
      id: 'wink-vip',
      name: 'Wink SVIP',
      short: 'Wink SVIP',
      badge: 'VIDEO HD',
      tier: 'SVIP',
      tone: 'iceRose',
      description: 'แอปแต่งวิดีโอผิวใสคมชัดระดับโปร',
      initialPackages: [
        { days: 7, price: 45 },
        { days: 30, price: 89 },
      ],
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as any;
    expect(created.app.id).toBe('wink-vip');
    expect(created.packages).toHaveLength(2);

    // 2) อัปโหลดไอคอนแอป PNG
    const fd = new FormData();
    fd.append('file', fakePng(99));
    const iconRes = await t.req('/api/admin/apps/wink-vip/icon', {
      method: 'PUT',
      headers: { Cookie: cookie },
      body: fd,
    });
    expect(iconRes.status).toBe(200);
    const afterIcon = (await iconRes.json()) as any;
    expect(afterIcon.app.iconUrl).toContain('/api/app-icon/wink-vip');
    expect(afterIcon.app.hasCustomIcon).toBe(true);

    // ดึงไฟล์รูปไอคอนจาก Public endpoint ต้องได้ 200 image/png
    const pubIcon = await t.req('/api/app-icon/wink-vip');
    expect(pubIcon.status).toBe(200);
    expect(pubIcon.headers.get('content-type')).toBe('image/png');

    // 3) แก้ไขข้อมูลในหน้าแก้ไขรายแอป + เพิ่มแพ็กเกจ 1 วัน + ลบแพ็กเกจที่ไม่ใช้
    const patchRes = await adminJson(t, cookie, '/api/admin/apps/wink-vip', 'PATCH', {
      name: 'Wink Studio SVIP',
      loginGuide: 'เลือกล็อกอินด้วยเบอร์โทรแล้วยืนยันเงื่อนไขก่อนใช้งาน',
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as any;
    expect(patched.app.name).toBe('Wink Studio SVIP');
    expect(patched.app.loginGuide).toContain('เลือกล็อกอิน');

    const pkgAddRes = await adminJson(t, cookie, '/api/admin/packages', 'POST', {
      appId: 'wink-vip',
      days: 1,
      price: 15,
    });
    expect(pkgAddRes.status).toBe(201);
    const newPkg = (await pkgAddRes.json()) as any;
    expect(newPkg.id).toBe('wink-vip-1');

    // ลบแพ็กเกจ 7 วันที่ยังไม่เคยขายได้สำเร็จ
    const delPkgRes = await adminJson(t, cookie, '/api/admin/packages/wink-vip-7', 'DELETE');
    expect(delPkgRes.status).toBe(200);

    // 4) เติมสต็อกและสั่งซื้อจากหน้าร้านจริง
    await t.addAccount('wink-vip-30', '089-999-8888', 'WINK-SECRET-99');

    const boot = (await (await t.req('/api/bootstrap')).json()) as any;
    expect(boot.apps.some((a: any) => a.id === 'wink-vip' && a.name === 'Wink Studio SVIP')).toBe(true);
    expect(boot.packages.some((p: any) => p.id === 'wink-vip-30' && p.available === 1)).toBe(true);

    const orderRes = await t.postJson('/api/orders', {
      packageId: 'wink-vip-30',
      line: 'ellie_customer',
      agree: true,
    });
    expect(orderRes.status).toBe(201);
    const ord = (await orderRes.json()) as any;
    expect(ord.appId).toBe('wink-vip');
    expect(ord.price).toBe(89);

    const slipFd = new FormData();
    slipFd.append('slip', fakePng(77));
    const slipRes = await t.req(`/api/orders/${ord.token}/slip`, { method: 'POST', body: slipFd });
    expect(slipRes.status).toBe(200);

    const revRes = await t.postJson(`/api/orders/${ord.token}/reveal`, {});
    const revealed = (await revRes.json()) as any;
    expect(revealed.credentials?.phone).toBe('089-999-8888');
    expect(revealed.credentials?.password).toBe('WINK-SECRET-99');

    // 5) แอปที่มีออเดอร์แล้วต้องป้องกันการลบทิ้งโดยไม่ตั้งใจ (409) แต่ซ่อนจากหน้าร้านได้ปลอดภัย
    const delBlocked = await adminJson(t, cookie, '/api/admin/apps/wink-vip', 'DELETE');
    expect(delBlocked.status).toBe(409);

    const hideRes = await adminJson(t, cookie, '/api/admin/apps/wink-vip', 'PATCH', { active: false });
    expect(hideRes.status).toBe(200);

    const bootAfterHide = (await (await t.req('/api/bootstrap')).json()) as any;
    expect(bootAfterHide.apps.some((a: any) => a.id === 'wink-vip')).toBe(false);
    expect(bootAfterHide.packages.some((p: any) => p.appId === 'wink-vip')).toBe(false);

    // สั่งซื้อแพ็กเกจของแอปที่ซ่อนแล้วไม่ได้
    const blockedOrder = await t.postJson('/api/orders', {
      packageId: 'wink-vip-30',
      line: 'user2',
      agree: true,
    });
    expect(blockedOrder.status).toBe(404);
  });

  it('2. แอปใหม่ที่ยังไม่มีออเดอร์สามารถลบทิ้งพร้อมแพ็กเกจได้สะอาด', async () => {
    const t = await setupTestEnv();
    const cookie = await loginCookie(t);

    const cRes = await adminJson(t, cookie, '/api/admin/apps', 'POST', {
      name: 'CapCut Pro',
      initialPackages: [{ days: 30, price: 79 }],
    });
    expect(cRes.status).toBe(201);
    const { app } = (await cRes.json()) as any;

    const dRes = await adminJson(t, cookie, `/api/admin/apps/${app.id}`, 'DELETE');
    expect(dRes.status).toBe(200);

    const list = (await (await adminJson(t, cookie, '/api/admin/apps', 'GET')).json()) as any[];
    expect(list.some((a) => a.id === app.id)).toBe(false);
  });
});
