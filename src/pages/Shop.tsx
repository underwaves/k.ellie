import { useEffect, useState } from 'react';
import { appOf, type AppId, type PackageDTO } from '../../shared/catalog';
import { AppIcon, AtelierRule, EdgeSticker, Sticker, type StickerName } from '../components/Art';
import { NavIcon } from '../components/Icons';
import { addToCart, clearCart, resolveCart, setCartQty, useCart } from '../lib/cart';
import { useApps } from '../lib/media';
import { useSearch } from '../lib/router';
import { burst, dur, toast } from '../lib/ui';

const FALLBACK_PACKS: PackageDTO[] = [
  { id: 'meitu-1', appId: 'meitu', days: 1, price: 10, available: 0 },
  { id: 'meitu-3', appId: 'meitu', days: 3, price: 20, available: 0 },
  { id: 'meitu-5', appId: 'meitu', days: 5, price: 25, available: 0 },
  { id: 'meitu-14', appId: 'meitu', days: 14, price: 40, available: 0 },
  { id: 'meitu-30', appId: 'meitu', days: 30, price: 60, available: 0 },
  { id: 'meitu-365', appId: 'meitu', days: 365, price: 350, available: 0 },
  { id: 'xvip-1', appId: 'xvip', days: 1, price: 20, available: 0 },
  { id: 'xvip-30', appId: 'xvip', days: 30, price: 60, available: 0 },
  { id: 'xsvip-1', appId: 'xsvip', days: 1, price: 30, available: 0 },
  { id: 'xsvip-7', appId: 'xsvip', days: 7, price: 50, available: 0 },
  { id: 'xsvip-30', appId: 'xsvip', days: 30, price: 90, available: 0 },
];

function parseAppFilter(search: string, validIds: Set<string>): 'all' | AppId {
  const q = new URLSearchParams(search).get('app');
  return q && validIds.has(q) ? q : 'all';
}

export function ShopPage({ pkgs, onCheckoutCart }: { pkgs: PackageDTO[]; onCheckoutCart: () => void }) {
  const cart = useCart();
  const search = useSearch();
  const allApps = useApps();
  const apps = allApps.filter((a) => a.active);
  const [filter, setFilter] = useState<'all' | AppId>(() => parseAppFilter(search, new Set(apps.map((a) => a.id))));
  const [popId, setPopId] = useState<{ id: string; seq: number } | null>(null);

  useEffect(() => {
    const activeIds = new Set(allApps.filter((a) => a.active).map((a) => a.id));
    setFilter(parseAppFilter(search, activeIds));
  }, [search, allApps]);

  const displayPkgs = pkgs.length ? pkgs : FALLBACK_PACKS;
  const { lines, totalQty, totalPrice } = resolveCart(cart, displayPkgs);
  const visibleApps = filter === 'all' ? apps : apps.filter((a) => a.id === filter);

  const handleAdd = (p: PackageDTO, e: React.MouseEvent) => {
    if (addToCart(p.id, p.available)) {
      burst(e.clientX, e.clientY, 14);
      setPopId({ id: p.id, seq: Date.now() });
    } else {
      toast('เพิ่มครบตามจำนวนที่มีในสต็อกแล้ว');
    }
  };

  return (
    <>
      <div className="intro">
        <Sticker name="bear-hug" size={68} float />
        <span className="kicker">Select Your Pass</span>
        <h1>เลือกแพ็กเกจใส่ตะกร้า</h1>
        <AtelierRule />
        <p className="lead">กดเพิ่มแพ็กเกจและจำนวนที่ต้องการ ระบบรวมยอดชำระและจัดส่งรหัสให้ครบในออเดอร์เดียว</p>

        <div className="filterBar" role="group" aria-label="กรองตามแอป">
          <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
            ทั้งหมด
          </button>
          {apps.map((a) => (
            <button key={a.id} type="button" aria-pressed={filter === a.id} onClick={() => setFilter(a.id)}>
              {a.short}
            </button>
          ))}
        </div>
      </div>

      <div className="shopGrid">
        <div className="catalog">
          {visibleApps.map((a, idx) => {
            const list = displayPkgs.filter((p) => p.appId === a.id).sort((x, y) => x.days - y.days);
            const cornerRotation: StickerName[] = ['bear-peek', 'ice-teacup', 'snowglobe', 'ice-heart', 'mittens', 'bear-teacup'];
            const cornerSticker = cornerRotation[idx % cornerRotation.length];
            return (
              <section className="appGroup" key={a.id}>
                <EdgeSticker name={cornerSticker} pos="tr" size={46} />
                <div className="appGroupHead">
                  <div className="appAvatar">
                    <AppIcon app={a.id} alt={a.name} />
                  </div>
                  <div>
                    <h2>{a.name}</h2>
                    <p className="muted" style={{ fontSize: '.9rem' }}>
                      {a.note || a.description}
                    </p>
                  </div>
                </div>

                {list.length === 0 ? (
                  <p className="muted" style={{ fontSize: '.9rem', padding: '6px 2px' }}>
                    กำลังเตรียมเปิดจำหน่ายแพ็กเกจของแอปนี้เร็วๆ นี้
                  </p>
                ) : (
                <div className="prodGrid">
                  {list.map((p) => {
                    const qty = Math.min(cart[p.id] ?? 0, Math.max(0, p.available));
                    const max = Math.min(p.available, 10);
                    return (
                      <article className={'prodCard' + (qty > 0 ? ' inCart' : '') + (!p.available ? ' out' : '')} key={p.id}>
                        {popId?.id === p.id && (
                          <span key={popId.seq} className="floatPlus" aria-hidden="true">
                            +1 ✦
                          </span>
                        )}
                        <div className="prodTop">
                          <div>
                            <div className="prodTitleRow">
                              <h3>{dur(p.days)}</h3>
                              {p.days === 30 && <span className="popBadge">ยอดนิยม</span>}
                              {p.days === 365 && <span className="popBadge luxe">คุ้มสุด</span>}
                            </div>
                            <span className="perDay">เฉลี่ย {(p.price / p.days).toFixed(2)} ฿ / วัน</span>
                          </div>
                          <span className={'pill ' + (p.available ? 'ok' : 'bad')}>
                            {p.available ? `พร้อมส่ง ${p.available}` : 'สินค้าหมด'}
                          </span>
                        </div>

                        <div className="prodBottom">
                          <div className="prodPrice">
                            <b>{p.price}</b>
                            <span>บาท</span>
                          </div>

                          {!p.available ? (
                            <button className="btn sm ghost" disabled>
                              หมดชั่วคราว
                            </button>
                          ) : qty > 0 ? (
                            <div className="stepper" role="group" aria-label={`จำนวน ${a.short} ${dur(p.days)}`}>
                              <button
                                type="button"
                                aria-label="ลดจำนวน"
                                onClick={() => setCartQty(p.id, qty - 1, p.available)}
                              >
                                <NavIcon name="minus" />
                              </button>
                              <span>{qty}</span>
                              <button
                                type="button"
                                aria-label="เพิ่มจำนวน"
                                disabled={qty >= max}
                                onClick={(e) => handleAdd(p, e)}
                              >
                                <NavIcon name="plus" />
                              </button>
                            </div>
                          ) : (
                            <button type="button" className="btn sm addBtn" onClick={(e) => handleAdd(p, e)}>
                              <NavIcon name="plus" /> ใส่ตะกร้า
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
                )}
              </section>
            );
          })}
        </div>

        <aside className="cartAside" id="cart-panel" aria-label="ตะกร้าสินค้า">
          <EdgeSticker name="bear-peek" pos="ledge-r" size={54} />
          <EdgeSticker name="bear-teacup" pos="bl" size={50} hideMobile />
          <div className="cartHead">
            <div className="row" style={{ gap: 8 }}>
              <NavIcon name="cart" />
              <h3>ตะกร้าของฉัน</h3>
              {totalQty > 0 && <span className="cartCount">{totalQty}</span>}
            </div>
            {lines.length > 0 && (
              <button type="button" className="clearBtn" onClick={clearCart}>
                <NavIcon name="trash" /> ล้างตะกร้า
              </button>
            )}
          </div>

          {lines.length === 0 ? (
            <div className="cartEmpty">
              <Sticker name="bear-heart" size={108} float />
              <p>
                <b>ยังไม่มีแพ็กเกจในตะกร้า</b>
              </p>
              <p className="cartMuted">กดปุ่ม “+ ใส่ตะกร้า” จากรายการด้านซ้าย เลือกคละแอปหรือหลายบัญชีได้ตามต้องการ</p>
            </div>
          ) : (
            <>
              <ul className="cartList">
                {lines.map(({ pkg: p, qty, subtotal }) => {
                  const a = appOf(p.appId);
                  const max = Math.min(p.available, 10);
                  return (
                    <li key={p.id}>
                      <div className="cartItemLeft">
                        <AppIcon app={p.appId} className="cartMiniIcon" />
                        <div className="cartItemInfo">
                          <b>
                            {a.short} • {dur(p.days)}
                          </b>
                          <small>
                            {p.price} ฿ × {qty} = <strong>{subtotal} บาท</strong>
                          </small>
                        </div>
                      </div>
                      <div className="stepper smStep">
                        <button type="button" aria-label="ลดจำนวน" onClick={() => setCartQty(p.id, qty - 1, p.available)}>
                          <NavIcon name="minus" />
                        </button>
                        <span>{qty}</span>
                        <button
                          type="button"
                          aria-label="เพิ่มจำนวน"
                          disabled={qty >= max}
                          onClick={(e) => handleAdd(p, e)}
                        >
                          <NavIcon name="plus" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="cartSummary">
                <div className="cartTotalRow">
                  <span>จำนวนทั้งหมด</span>
                  <span>{totalQty} บัญชี</span>
                </div>
                <div className="cartTotalRow big">
                  <span>ยอดชำระรวม</span>
                  <b>{totalPrice} บาท</b>
                </div>
                <button type="button" className="btn wide" onClick={onCheckoutCart}>
                  ไปหน้าชำระเงิน <NavIcon name="arrow" />
                </button>
                <p className="cartFootNote">
                  <Sticker name="ice-heart" size={20} className="inlineSticker" /> ล็อกจองสต็อกทันทีเมื่อกดไปชำระเงิน
                </p>
              </div>
            </>
          )}
        </aside>
      </div>

      {totalQty > 0 && (
        <div className="cartFloatingBar">
          <a href="#cart-panel" className="cartFloatInfo" onClick={(e) => {
            e.preventDefault();
            document.getElementById('cart-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}>
            <small>ในตะกร้า {totalQty} บัญชี (แตะดูรายการ)</small>
            <b>รวม {totalPrice} บาท</b>
          </a>
          <button type="button" className="btn sm" onClick={onCheckoutCart}>
            ไปชำระเงิน <NavIcon name="arrow" />
          </button>
        </div>
      )}
    </>
  );
}
