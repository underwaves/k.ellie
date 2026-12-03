import { useEffect, useState } from 'react';
import { appOf, type OrderItemDTO, type OrderView, type PackageDTO, type PublicSettings } from '../../shared/catalog';
import { EdgeSticker, Sticker } from '../components/Art';
import { Delivered } from '../components/Delivered';
import { NavIcon } from '../components/Icons';
import { Checkout } from './Checkout';
import { api } from '../lib/api';
import { setCartQty } from '../lib/cart';
import { navigate } from '../lib/router';
import { dur, forgetToken, myTokens, rememberToken, toast, when } from '../lib/ui';

const BADGE: Record<string, [string, string]> = {
  pending_payment: ['warn', 'รอชำระเงิน'],
  delivered: ['ok', 'ส่งรหัสแล้ว'],
  manual_review: ['warn', 'รอร้านตรวจสลิป'],
  claim_open: ['warn', 'รอร้านตรวจเคลม'],
  claim_closed: ['ok', 'ปิดเคลมแล้ว'],
  rejected: ['bad', 'สลิปไม่ผ่าน'],
  cancelled: ['bad', 'หมดเวลา'],
};

function orderTitle(o: OrderView) {
  const items: OrderItemDTO[] = o.items ?? [];
  if (items.length <= 1 && (items[0]?.qty ?? 1) === 1) {
    return `${appOf(o.appId).name} • ${dur(o.days)}`;
  }
  return items.map((it) => `${appOf(it.appId).short} ${dur(it.days)}${it.qty > 1 ? ` ×${it.qty}` : ''}`).join(' + ');
}

export function OrdersPage({ settings }: { settings: PublicSettings | null }) {
  const [list, setList] = useState<OrderView[] | null>(null);
  const [lookupCode, setLookupCode] = useState('');
  const [lookupLine, setLookupLine] = useState('');
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const tokens = myTokens();
    if (!tokens.length) {
      setList([]);
      return;
    }
    let alive = true;
    Promise.all(
      tokens.map((t) =>
        api.order(t).catch((e) => {
          if (e?.status === 404) forgetToken(t);
          return null;
        }),
      ),
    ).then((res) => {
      if (alive) setList(res.filter((x): x is OrderView => !!x));
    });
    return () => {
      alive = false;
    };
  }, []);

  const updateOne = (updated: OrderView) =>
    setList((prev) => (prev ? prev.map((o) => (o.token === updated.token ? updated : o)) : prev));

  const buyAgain = (o: OrderView) => {
    for (const it of o.items ?? []) {
      setCartQty(it.packageId, it.qty, 10);
    }
    toast('เพิ่มแพ็กเกจเดิมลงตะกร้าแล้ว');
    navigate('/shop');
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupCode.trim() || !lookupLine.trim() || searching) return;
    setSearching(true);
    try {
      const found = await api.lookupOrder(lookupCode.trim(), lookupLine.trim());
      rememberToken(found.token);
      setList((prev) => {
        const cur = prev ?? [];
        return [found, ...cur.filter((x) => x.token !== found.token)];
      });
      setLookupCode('');
      setLookupLine('');
      toast(`ดึงข้อมูลออเดอร์ ${found.code} สำเร็จ`);
    } catch (err: any) {
      toast(err.message || 'ไม่พบออเดอร์ที่ตรงกัน');
    } finally {
      setSearching(false);
    }
  };

  return (
    <>
      <div className="intro">
        <Sticker name="bear-heart" size={66} float />
        <span className="eyebrow">
          <NavIcon name="orders" />
          ประวัติการสั่งซื้อและการค้นหาย้อนหลัง
        </span>
        <h1>ออเดอร์ของฉัน</h1>
        <p className="lead">ดูเบอร์และรหัสที่ซื้อจากเครื่องนี้ หรือกรอกเลขออเดอร์เพื่อดึงข้อมูลจากเครื่องอื่น</p>
      </div>

      <section className="panel">
        <EdgeSticker name="bear-peek" pos="tr" size={52} />
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3>ค้นหาออเดอร์ย้อนหลัง (กรณีเปลี่ยนเครื่องหรือเปิดจากแอปอื่น)</h3>
        </div>
        <form className="formgrid" onSubmit={handleLookup}>
          <label className="field">
            เลขออเดอร์
            <input
              type="text"
              placeholder="เช่น EL-7K3QX9"
              maxLength={14}
              value={lookupCode}
              onChange={(e) => setLookupCode(e.target.value)}
              required
            />
          </label>
          <label className="field">
            ชื่อ LINE ที่กรอกตอนสั่งซื้อ
            <input
              type="text"
              placeholder="ชื่อ LINE เดิมตอนสั่งซื้อ"
              maxLength={40}
              value={lookupLine}
              onChange={(e) => setLookupLine(e.target.value)}
              required
            />
          </label>
          <button className="btn" disabled={searching}>
            {searching ? 'กำลังค้นหา...' : 'ค้นหาออเดอร์'}
          </button>
        </form>
      </section>

      {list === null ? (
        <section className="panel" style={{ alignItems: 'center', textAlign: 'center' }}>
          <p className="lead">กำลังโหลดออเดอร์...</p>
        </section>
      ) : list.length ? (
        list.map((o) => {
          const [cls, text] = BADGE[o.status] ?? ['warn', o.status];
          return (
            <section className="panel" key={o.token}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h2>{orderTitle(o)}</h2>
                <div className="row" style={{ gap: 8 }}>
                  <span className={`pill ${cls}`}>{text}</span>
                  {o.status !== 'pending_payment' && (
                    <button type="button" className="btn sm ghost" onClick={() => buyAgain(o)}>
                      สั่งซื้ออีกครั้ง
                    </button>
                  )}
                </div>
              </div>
              <p className="lead">
                เลขที่ <b>{o.code}</b> • สร้างเมื่อ {when(o.createdAt)} • ยอดรวม {o.price} บาท
              </p>
              {o.status === 'pending_payment' ? (
                <div className="row">
                  <a className="btn sm" href={`/order/${o.token}`}>
                    ไปหน้าชำระเงินและแนบสลิป
                  </a>
                </div>
              ) : (
                <Delivered order={o} onChange={updateOne} settings={settings} />
              )}
            </section>
          );
        })
      ) : (
        <section className="panel" style={{ alignItems: 'center', textAlign: 'center', paddingBlock: 38 }}>
          <EdgeSticker name="ice-heart" pos="tl" size={44} />
          <EdgeSticker name="bear-teacup" pos="br" size={54} hideMobile />
          <Sticker name="bear-sleep" size={142} float />
          <h2>ยังไม่มีออเดอร์ในเบราว์เซอร์นี้</h2>
          <p className="lead">เมื่อซื้อสำเร็จ เบอร์และรหัสเข้าใช้งานจะแสดงที่หน้านี้โดยอัตโนมัติ</p>
          <a className="btn" href="/shop">
            เลือกซื้อแพ็กเกจ
          </a>
        </section>
      )}
    </>
  );
}

export function OrderTokenPage({
  token,
  pkgs,
  settings,
  onRefreshPackages,
}: {
  token: string;
  pkgs: PackageDTO[];
  settings: PublicSettings | null;
  onRefreshPackages: () => void;
}) {
  const [order, setOrder] = useState<OrderView | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    setOrder(null);
    setErr('');
    api
      .order(token)
      .then((o) => {
        if (!alive) return;
        rememberToken(o.token);
        setOrder(o);
      })
      .catch((e) => {
        if (alive) setErr(e.message || 'ไม่พบออเดอร์');
      });
    return () => {
      alive = false;
    };
  }, [token]);

  if (err) {
    return (
      <section className="panel" style={{ alignItems: 'center', textAlign: 'center', paddingBlock: 38 }}>
        <h2>ไม่พบออเดอร์</h2>
        <p className="lead">{err}</p>
        <a className="btn" href="/">
          กลับหน้าแรก
        </a>
      </section>
    );
  }
  if (!order) {
    return (
      <section className="panel" style={{ alignItems: 'center', textAlign: 'center' }}>
        <p className="lead">กำลังโหลดข้อมูลออเดอร์...</p>
      </section>
    );
  }
  if (order.status === 'pending_payment' || order.status === 'manual_review') {
    return (
      <Checkout
        packageId={`${order.appId}-${order.days}`}
        pkgs={pkgs}
        settings={settings}
        initialOrder={order}
        onRefreshPackages={onRefreshPackages}
      />
    );
  }
  const [cls, text] = BADGE[order.status] ?? ['warn', order.status];
  return (
    <section className="panel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>{orderTitle(order)}</h1>
        <span className={`pill ${cls}`}>{text}</span>
      </div>
      <p className="lead">
        เลขที่ <b>{order.code}</b> • สร้างเมื่อ {when(order.createdAt)} • ยอดรวม {order.price} บาท
      </p>
      <Delivered order={order} onChange={setOrder} settings={settings} />
    </section>
  );
}
