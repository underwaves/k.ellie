import { useEffect, useRef, useState } from 'react';
import {
  CHECKS,
  RULES,
  appOf,
  type CouponPreviewDTO,
  type OrderItemDTO,
  type OrderView,
  type PackageDTO,
  type PublicSettings,
} from '../../shared/catalog';
import { buildPromptPayPayload } from '../../shared/promptpay';
import { Bear, CrystalFlake, EdgeSticker, Sticker } from '../components/Art';
import { Delivered } from '../components/Delivered';
import { NavIcon } from '../components/Icons';
import { api } from '../lib/api';
import { clearCart, resolveCart, useCart } from '../lib/cart';
import { navigate } from '../lib/router';
import { burst, clock, copy, dur, forgetToken, rememberToken, sleep, still, tier, toast } from '../lib/ui';

export function Checkout({
  packageId,
  pkgs,
  settings,
  initialOrder,
  onRefreshPackages,
}: {
  packageId: string | null;
  pkgs: PackageDTO[];
  settings: PublicSettings | null;
  initialOrder?: OrderView | null;
  onRefreshPackages: () => void;
}) {
  const cart = useCart();
  const singlePkg = packageId ? (pkgs.find((p) => p.id === packageId) ?? null) : null;
  const cartResolved = resolveCart(cart, pkgs);

  const [order, setOrder] = useState<OrderView | null>(initialOrder ?? null);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(() => {
    if (!initialOrder) return 1;
    return ['delivered', 'claim_open', 'claim_closed'].includes(initialOrder.status) ? 4 : 2;
  });
  const [line, setLine] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [drag, setDrag] = useState(false);
  const [fail, setFail] = useState('');
  const [checkStates, setCheckStates] = useState<('wait' | 'ok' | 'bad')[]>(() => CHECKS.map(() => 'wait'));
  const [couponInput, setCouponInput] = useState('');
  const [coupon, setCoupon] = useState<CouponPreviewDTO | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponErr, setCouponErr] = useState('');
  const [dynamicQr, setDynamicQr] = useState('');
  const [useStaticQr, setUseStaticQr] = useState(false);
  const [resLeft, setResLeft] = useState<number | null>(null);
  const runRef = useRef(0);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  // นับถอยหลังเวลาจองสต็อก 15 นาทีในขั้นชำระเงิน
  useEffect(() => {
    if (step !== 2 || !order || order.status !== 'pending_payment') {
      setResLeft(null);
      return;
    }
    const offset = order.serverNow - Date.now();
    const tick = () => setResLeft(Math.max(0, order.reservedUntil - (Date.now() + offset)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [step, order?.token, order?.status, order?.reservedUntil, order?.serverNow]);

  // เช็กสถานะอัตโนมัติทุก 6 วินาทีเมื่อรอร้านตรวจสลิป (manual_review)
  useEffect(() => {
    if (step !== 2 || !order || order.status !== 'manual_review') return;
    let alive = true;
    const poll = setInterval(async () => {
      try {
        const fresh = await api.order(order.token);
        if (!alive) return;
        if (fresh.status !== order.status) {
          setOrder(fresh);
          onRefreshPackages();
          if (['delivered', 'claim_open', 'claim_closed'].includes(fresh.status)) {
            setStep(4);
            burst(innerWidth / 2, innerHeight / 3, 60);
            toast('ร้านอนุมัติสลิปเรียบร้อยแล้ว! ปัดน้ำแข็งรับรหัสได้เลย');
          } else if (fresh.status === 'rejected') {
            setFail('ร้านตรวจสอบสลิปแล้วไม่ผ่าน กรุณาติดต่อ LINE ร้าน');
          }
        }
      } catch {}
    }, 6000);
    return () => {
      alive = false;
      clearInterval(poll);
    };
  }, [step, order?.token, order?.status, onRefreshPackages]);

  // รายการที่จะสั่งซื้อ (ถ้าสร้างออเดอร์แล้วใช้ออเดอร์จริง ถ้ายังไม่สร้างใช้ singlePkg หรือตะกร้า)
  const summaryItems: OrderItemDTO[] = order
    ? order.items
    : singlePkg
      ? [{ packageId: singlePkg.id, appId: singlePkg.appId, days: singlePkg.days, qty: 1, unitPrice: singlePkg.price }]
      : cartResolved.lines.map((l) => ({
          packageId: l.pkg.id,
          appId: l.pkg.appId,
          days: l.pkg.days,
          qty: l.qty,
          unitPrice: l.pkg.price,
        }));

  const subtotal = order
    ? order.price + (order.discount ?? 0)
    : summaryItems.reduce((s, it) => s + it.unitPrice * it.qty, 0);
  const discount = order ? (order.discount ?? 0) : (coupon?.discount ?? 0);
  const appliedCode = order ? order.couponCode : coupon?.code ?? null;
  const price = order ? order.price : Math.max(1, subtotal - discount);
  const totalAccounts = summaryItems.reduce((s, it) => s + it.qty, 0);
  const promptPayId = settings?.payment?.promptPay ?? '';

  useEffect(() => {
    if (step !== 2 || !promptPayId || !price) {
      setDynamicQr('');
      return;
    }
    const payload = buildPromptPayPayload(promptPayId, price);
    if (!payload) {
      setDynamicQr('');
      return;
    }
    let alive = true;
    import('qrcode')
      .then((m) => m.default.toDataURL(payload, { width: 240, margin: 1, color: { dark: '#0f172a', light: '#ffffff' } }))
      .then((url) => {
        if (alive) setDynamicQr(url);
      })
      .catch(() => {
        if (alive) setDynamicQr('');
      });
    return () => {
      alive = false;
    };
  }, [step, promptPayId, price]);

  if (!summaryItems.length || !price) {
    return (
      <section className="panel" style={{ alignItems: 'center', textAlign: 'center', paddingBlock: 38 }}>
        <div style={{ width: 140 }}>
          <Bear t={0} />
        </div>
        <h2>ยังไม่มีแพ็กเกจที่เลือก</h2>
        <p className="lead">เลือกแพ็กเกจใส่ตะกร้าก่อนดำเนินการสั่งซื้อ</p>
        <a className="btn" href="/shop">
          ไปหน้าเลือกแพ็กเกจ
        </a>
      </section>
    );
  }

  const maxDays = Math.max(...summaryItems.map((x) => x.days));
  const pay = settings?.payment;
  const contactLine = settings?.contact.line || '@399ucvyg';

  const storeClosed = settings?.store ? !settings.store.isOpen : false;

  const handleApplyCoupon = async () => {
    const code = couponInput.trim();
    if (!code || couponBusy) return;
    setCouponBusy(true);
    setCouponErr('');
    try {
      const res = await api.previewCoupon(
        code,
        summaryItems.map((it) => ({ packageId: it.packageId, qty: it.qty })),
      );
      setCoupon(res);
      toast(`ใช้โค้ด ${res.code} ลด ${res.discount} บาทแล้ว`);
    } catch (e: any) {
      setCoupon(null);
      setCouponErr(e.message || 'ใช้โค้ดส่วนลดไม่ได้');
    } finally {
      setCouponBusy(false);
    }
  };

  const handleToPay = async () => {
    if (busy || storeClosed) return;
    setBusy(true);
    setFail('');
    try {
      const created = singlePkg
        ? await api.createOrder(singlePkg.id, line.trim(), agree, coupon?.code)
        : await api.createCartOrder(
            summaryItems.map((it) => ({ packageId: it.packageId, qty: it.qty })),
            line.trim(),
            agree,
            coupon?.code,
          );
      rememberToken(created.token);
      if (!singlePkg) clearCart();
      setOrder(created);
      setStep(2);
      onRefreshPackages();
    } catch (e: any) {
      toast(e.message || 'สร้างออเดอร์ไม่สำเร็จ');
      onRefreshPackages();
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!order || busy) return;
    setBusy(true);
    try {
      await api.cancelOrder(order.token);
      forgetToken(order.token);
      toast('ยกเลิกออเดอร์และคืนสต็อกแล้ว');
      onRefreshPackages();
      navigate('/shop');
    } catch (e: any) {
      toast(e.message || 'ยกเลิกออเดอร์ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleFile = (f: File | null, keepFail = false) => {
    if (preview) URL.revokeObjectURL(preview);
    setFile(f);
    setPreview(f ? URL.createObjectURL(f) : '');
    if (!keepFail) setFail('');
  };

  const handleVerify = async () => {
    if (!order || !file || busy) return;
    const mine = ++runRef.current;
    setBusy(true);
    setFail('');
    setCheckStates(CHECKS.map(() => 'wait'));
    setStep(3);

    try {
      const res = await api.submitSlip(order.token, file);
      if (mine !== runRef.current) return;

      const failAt = res.status === 'rejected' ? (res.failedAt ?? 0) : -1;
      for (let i = 0; i < CHECKS.length; i++) {
        if (!still) await sleep(360);
        if (mine !== runRef.current) return;
        const isBad = i === failAt;
        setCheckStates((prev) => prev.map((v, idx) => (idx === i ? (isBad ? 'bad' : 'ok') : v)));
        if (isBad) {
          if (!still) await sleep(850);
          if (mine !== runRef.current) return;
          setOrder(res.order);
          handleFile(null, true);
          setFail(res.reason || CHECKS[i][1]);
          setStep(2);
          return;
        }
      }

      setOrder(res.order);
      onRefreshPackages();
      if (res.status === 'passed' || (res.status === 'already' && res.ok)) {
        setStep(4);
        burst(innerWidth / 2, innerHeight / 3, 70);
      } else {
        setStep(2);
      }
    } catch (e: any) {
      if (mine !== runRef.current) return;
      setFail(e.message || 'ส่งสลิปไม่สำเร็จ');
      setStep(2);
    } finally {
      if (mine === runRef.current) setBusy(false);
    }
  };

  const stepLabels = ['ยอมรับกฎ', 'ชำระเงิน', 'ตรวจสลิป', 'รับรหัส'];

  return (
    <>
      <h1>สั่งซื้อแพ็กเกจ</h1>
      <ol className="steps">
        {stepLabels.map((label, i) => (
          <li key={label} className={i + 1 === step ? 'on' : i + 1 < step ? 'done' : ''}>
            {label}
          </li>
        ))}
      </ol>
      <div className="checkout">
        <div className="panel">
          <EdgeSticker name="ice-heart" pos="tl" size={42} />
          <EdgeSticker name="bear-teacup" pos="br" size={52} hideMobile />
          {step === 1 && (
            <>
              <div className="secHead">
                <Sticker name="mittens" size={40} />
                <h2>กฎของร้าน (โปรดอ่านก่อนสั่งซื้อ)</h2>
              </div>
              <ol className="rules">
                {RULES.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ol>
              <label className="field">
                ชื่อ LINE ของลูกค้า (สำหรับติดต่อกรณีเคลม)
                <input
                  type="text"
                  maxLength={40}
                  placeholder="เช่น ellie_customer"
                  value={line}
                  onChange={(e) => setLine(e.target.value)}
                />
              </label>
              <div className="couponBox">
                <label className="field" style={{ flex: 1 }}>
                  โค้ดส่วนลด (ถ้ามี)
                  <div className="couponRow">
                    <input
                      type="text"
                      maxLength={24}
                      placeholder="เช่น ELLIE10"
                      value={couponInput}
                      disabled={!!coupon}
                      onChange={(e) => {
                        setCouponInput(e.target.value.toUpperCase());
                        setCouponErr('');
                      }}
                    />
                    {coupon ? (
                      <button
                        type="button"
                        className="btn ghost sm"
                        onClick={() => {
                          setCoupon(null);
                          setCouponInput('');
                          setCouponErr('');
                        }}
                      >
                        ยกเลิกโค้ด
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn ghost sm"
                        disabled={!couponInput.trim() || couponBusy}
                        onClick={handleApplyCoupon}
                      >
                        {couponBusy ? 'กำลังตรวจ...' : 'ใช้โค้ด'}
                      </button>
                    )}
                  </div>
                </label>
                {coupon && (
                  <p className="msg ok" style={{ marginTop: 8 }}>
                    ใช้โค้ด <b>{coupon.code}</b> สำเร็จ ลดทันที {coupon.discount} บาท (ยอดสุทธิ {price} บาท)
                  </p>
                )}
                {couponErr && (
                  <p className="msg bad" style={{ marginTop: 8 }}>
                    {couponErr}
                  </p>
                )}
              </div>
              <label className="check">
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                <span>ตรวจรายการแล้ว อ่านและยอมรับกฎของร้านครบทุกข้อ</span>
              </label>
              {storeClosed && (
                <p className="msg warn">
                  {settings?.store?.closedMessage || 'ร้านปิดรับออเดอร์ชั่วคราว ขออภัยในความไม่สะดวก'}
                </p>
              )}
              <div className="row">
                <button className="btn" disabled={!(agree && line.trim()) || busy || storeClosed} onClick={handleToPay}>
                  {busy ? 'กำลังจองบัญชี...' : `ไปชำระเงิน (${price} บาท)`}
                </button>
                <a className="btn ghost" href={singlePkg ? '/' : '/shop'}>
                  แก้ไขรายการ
                </a>
              </div>
            </>
          )}

          {step === 2 && order && (
            <>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h2>สแกนจ่าย {price} บาท</h2>
                <div className="row" style={{ gap: 6 }}>
                  <span className="pill ok">
                    จอง {totalAccounts} บัญชี • {order.code}
                  </span>
                  {order.status === 'pending_payment' && resLeft !== null && (
                    <span className={'pill ' + (resLeft > 180_000 ? 'ok' : resLeft > 0 ? 'warn' : 'bad')}>
                      {resLeft > 0 ? `เหลือเวลาจอง ${clock(resLeft)}` : 'หมดเวลาจองแล้ว'}
                    </span>
                  )}
                </div>
              </div>
              <p className="lead">โอนยอดรวมให้ตรง {price} บาทในครั้งเดียว แล้วแนบรูปสลิปที่มี QR ธนาคารด้านล่าง</p>
              {order.status === 'manual_review' && (
                <p className="msg warn" role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <Sticker name="bear-sleep" size={42} className="inlineSticker" />
                  <span>
                    ได้รับสลิปแล้ว อยู่ระหว่างให้ร้านตรวจสอบ ({order.code}) — หน้านี้จะอัปเดตอัตโนมัติทันทีที่ร้านอนุมัติ
                    หรือเปิดดูภายหลังที่ <a href={`/order/${order.token}`}>ลิงก์ออเดอร์นี้</a> • LINE {contactLine}
                  </span>
                </p>
              )}
              {fail && (
                <p className="msg bad" role="alert">
                  ตรวจสลิปไม่ผ่าน: {fail} • ตรวจสลิปแล้วแนบใหม่ หรือติดต่อ LINE {contactLine}
                </p>
              )}
              <div className="pay">
                {dynamicQr && (!pay?.hasQr || !useStaticQr) ? (
                  <div className="qrWrap">
                    <div className="qr real">
                      <img src={dynamicQr} alt={`QR พร้อมเพย์ยอด ${price} บาท`} />
                    </div>
                    <span className="pill ok" style={{ fontSize: '.76rem' }}>
                      QR ล็อกยอด {price} ฿ อัตโนมัติ
                    </span>
                    <div className="row" style={{ justifyContent: 'center', gap: 6 }}>
                      <a className="btn sm ghost" href={dynamicQr} download={`QR-${order.code}-${price}THB.png`}>
                        บันทึกรูป QR
                      </a>
                      {pay?.hasQr && (
                        <button type="button" className="btn sm ghost" onClick={() => setUseStaticQr(true)}>
                          ดู QR ร้าน
                        </button>
                      )}
                    </div>
                  </div>
                ) : pay?.hasQr ? (
                  <div className="qrWrap">
                    <div className="qr real">
                      <img src="/api/qr" alt="QR ชำระเงินของร้าน" />
                    </div>
                    <div className="row" style={{ justifyContent: 'center', gap: 6 }}>
                      <a className="btn sm ghost" href="/api/qr" download={`QR-${order.code}.png`}>
                        บันทึกรูป QR
                      </a>
                      {dynamicQr && (
                        <button type="button" className="btn sm ghost" onClick={() => setUseStaticQr(false)}>
                          ใช้ QR ล็อกยอด {price} ฿
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="qr">
                    <b>
                      ยังไม่ได้ตั้ง QR
                      <br />
                      โอนตามเลขบัญชี
                    </b>
                  </div>
                )}
                <div className="bankInfo">
                  {pay?.bankName || pay?.accountNumber || pay?.promptPay ? (
                    <>
                      {pay.bankName && (
                        <p style={{ fontSize: '1.08rem' }}>
                          <b>{pay.bankName}</b>
                        </p>
                      )}
                      {pay.accountName && <p className="muted">ชื่อบัญชี: {pay.accountName}</p>}
                      {pay.accountNumber && (
                        <div className="acctRow">
                          <span>
                            เลขบัญชี: <b>{pay.accountNumber}</b>
                          </span>
                          <button type="button" className="btn sm ghost" onClick={() => copy(pay.accountNumber)}>
                            <NavIcon name="copy" /> คัดลอก
                          </button>
                        </div>
                      )}
                      {pay.promptPay && (
                        <div className="acctRow">
                          <span>
                            พร้อมเพย์: <b>{pay.promptPay}</b>
                          </span>
                          <button type="button" className="btn sm ghost" onClick={() => copy(pay.promptPay)}>
                            <NavIcon name="copy" /> คัดลอก
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="lead">เจ้าของร้านยังไม่ได้ตั้งค่าบัญชีรับเงินในหน้าหลังบ้าน</p>
                  )}
                </div>
              </div>
              {order.status === 'pending_payment' && (
                <>
                  <div
                    className={'dropzone' + (drag ? ' drag' : '')}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDrag(true);
                    }}
                    onDragLeave={() => setDrag(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDrag(false);
                      handleFile(e.dataTransfer.files?.[0] ?? null);
                    }}
                  >
                    <input
                      type="file"
                      id="slip"
                      aria-label="แนบรูปสลิป"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => handleFile(e.target.files?.[0] ?? null)}
                    />
                    {preview ? (
                      <>
                        <img src={preview} alt="สลิปที่แนบ" />
                        <span className="pill ok">แนบไฟล์แล้ว: {file?.name} (แตะเพื่อเปลี่ยนรูป)</span>
                      </>
                    ) : (
                      <>
                        <Sticker name="ice-teacup" size={68} float />
                        <b>แตะเพื่อเลือกรูปสลิป หรือลากไฟล์มาวางที่นี่</b>
                        <span className="muted" style={{ fontSize: '.84rem' }}>
                          รองรับไฟล์ JPG, PNG, WEBP ขนาดไม่เกิน 5 MB
                        </span>
                      </>
                    )}
                  </div>
                  <div className="row">
                    <button className="btn" disabled={!file || busy} onClick={handleVerify}>
                      ส่งสลิปให้ตรวจ
                    </button>
                    <button className="btn ghost" onClick={() => navigate(`/order/${order.token}`)}>
                      เก็บลิงก์ออเดอร์นี้
                    </button>
                    <button type="button" className="linkbtn" style={{ marginLeft: 'auto', color: 'var(--muted)' }} disabled={busy} onClick={handleCancelOrder}>
                      ยกเลิกออเดอร์
                    </button>
                  </div>
                </>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <h2>กำลังตรวจสลิปอัตโนมัติ</h2>
              <p className="lead">กรุณารอสักครู่ อย่าเพิ่งปิดหน้านี้</p>
              <div className="scan">
                <div className="slipart" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <div style={{ margin: 'auto', zIndex: 1 }}>
                    <Sticker name="snowglobe" size={64} float />
                  </div>
                  <b />
                </div>
                <ul className="checks" aria-live="polite">
                  {CHECKS.map((c, i) => (
                    <li key={c[0]} className={checkStates[i] === 'wait' ? '' : checkStates[i]}>
                      <span>{c[0]}</span>
                      <span>{checkStates[i] === 'ok' ? '✓ ผ่าน' : checkStates[i] === 'bad' ? '✕ ไม่ผ่าน' : 'รอตรวจ...'}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}

          {step === 4 && order && (
            <>
              <p className="msg ok">
                ชำระเงินสำเร็จ ออเดอร์ {order.code} ({totalAccounts} บัญชี)
              </p>
              <Delivered order={order} onChange={setOrder} settings={settings} />
              <div className="row">
                <a className="btn sm ghost" href={`/order/${order.token}`}>
                  เปิดลิงก์ออเดอร์นี้ (บุ๊กมาร์กเก็บไว้ดูย้อนหลังได้)
                </a>
              </div>
            </>
          )}
        </div>

        <aside className="summary">
          <EdgeSticker name="bear-peek" pos="tr" size={50} />
          <EdgeSticker name="snowglobe" pos="bl" size={48} hideMobile />
          <Bear t={tier(maxDays)} />
          <CrystalFlake size={26} />
          {summaryItems.length === 1 && summaryItems[0].qty === 1 ? (
            <>
              <h3>{appOf(summaryItems[0].appId).name}</h3>
              <p>ระยะเวลา {dur(summaryItems[0].days)}</p>
              <p className="price">{price} บาท</p>
              {discount > 0 && (
                <p className="pill ok" style={{ fontSize: '.8rem' }}>
                  โค้ด {appliedCode} ลด -{discount} ฿ (จาก {subtotal} ฿)
                </p>
              )}
              <p style={{ color: 'var(--muted)', fontSize: '.88rem' }}>{appOf(summaryItems[0].appId).note}</p>
            </>
          ) : (
            <>
              <h3>สรุปรายการสั่งซื้อ ({totalAccounts} บัญชี)</h3>
              <ul className="summaryList">
                {summaryItems.map((it) => (
                  <li key={it.packageId}>
                    <span>
                      {appOf(it.appId).short} • {dur(it.days)} × {it.qty}
                    </span>
                    <b>{it.unitPrice * it.qty} ฿</b>
                  </li>
                ))}
              </ul>
              {discount > 0 && (
                <p className="pill ok" style={{ fontSize: '.8rem' }}>
                  โค้ด {appliedCode} ลด -{discount} ฿ (จาก {subtotal} ฿)
                </p>
              )}
              <p className="price">{price} บาท</p>
            </>
          )}
          <div className="summaryMeta">
            <span>⚡ รับรหัสอัตโนมัติทันทีหลังตรวจสลิป</span>
            <span>🛡️ รับประกันเคลมภายใน 20 นาทีแรก</span>
          </div>
        </aside>
      </div>
    </>
  );
}
