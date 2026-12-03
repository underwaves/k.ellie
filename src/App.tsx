import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type { AppDTO, PackageDTO, PublicSettings, ReviewDTO } from '../shared/catalog';
import { AppIcon, AtelierRule, EdgeSticker, Logo, Sticker } from './components/Art';
import { HeroShowcase } from './components/HeroShowcase';
import { NavIcon } from './components/Icons';
import { Snow } from './components/Snow';
import { api } from './lib/api';
import { resolveCart, useCart } from './lib/cart';
import { setAppsStore, setMediaMap, useApps, useMedia } from './lib/media';
import { navigate, usePath } from './lib/router';
import { copy, setToast, still } from './lib/ui';
import { ShopPage } from './pages/Shop';

const AdminPage = lazy(() => import('./pages/Admin').then((m) => ({ default: m.AdminPage })));
const Checkout = lazy(() => import('./pages/Checkout').then((m) => ({ default: m.Checkout })));
const GuidePage = lazy(() => import('./pages/Guide').then((m) => ({ default: m.GuidePage })));
const OrdersPage = lazy(() => import('./pages/Orders').then((m) => ({ default: m.OrdersPage })));
const OrderTokenPage = lazy(() => import('./pages/Orders').then((m) => ({ default: m.OrderTokenPage })));

const BOOT_CACHE_KEY = 'ellie-boot-v1';

function readBootCache() {
  try {
    const raw = localStorage.getItem(BOOT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.settings?.media) setMediaMap(parsed.settings.media);
    if (Array.isArray(parsed?.apps)) setAppsStore(parsed.apps);
    return parsed as {
      apps?: AppDTO[];
      packages: PackageDTO[];
      settings: PublicSettings;
      reviews: { reviews: ReviewDTO[]; count: number; avg: number };
    };
  } catch {
    return null;
  }
}

function isDarkNow() {
  return document.documentElement.dataset.theme === 'dark';
}

export function App() {
  const path = usePath();
  const cart = useCart();
  const media = useMedia();
  const apps = useApps();
  const cached = useRef(readBootCache());
  const [pkgs, setPkgs] = useState<PackageDTO[]>(() => cached.current?.packages ?? []);
  const [pkgErr, setPkgErr] = useState(false);
  const [settings, setSettings] = useState<PublicSettings | null>(() => cached.current?.settings ?? null);
  const [reviewsData, setReviewsData] = useState<{ reviews: ReviewDTO[]; count: number; avg: number }>(
    () => cached.current?.reviews ?? { reviews: [], count: 0, avg: 0 },
  );
  const lastFetchRef = useRef(0);
  const [dark, setDark] = useState(isDarkNow);
  const [toastMsg, setToastMsg] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [cartPop, setCartPop] = useState(false);
  const prevCartRef = useRef(0);
  const scrollBarRef = useRef<HTMLDivElement>(null);

  const { totalQty: cartCount } = resolveCart(cart, pkgs);
  const totalAvailable = pkgs.reduce((s, p) => s + p.available, 0);

  // เด้งปุ่มตะกร้าเบาๆ ทุกครั้งที่เพิ่มสินค้าเข้าตะกร้า
  useEffect(() => {
    if (cartCount > prevCartRef.current) {
      setCartPop(true);
      const t = setTimeout(() => setCartPop(false), 380);
      prevCartRef.current = cartCount;
      return () => clearTimeout(t);
    }
    prevCartRef.current = cartCount;
  }, [cartCount]);

  // แถบความคืบหน้าการเลื่อนหน้าแบบเส้นน้ำแข็งบาง 2px ด้านบนสุด
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = scrollBarRef.current;
      if (!el) return;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 20 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      el.style.transform = `scaleX(${p})`;
      el.style.opacity = p > 0.01 ? '1' : '0';
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      removeEventListener('scroll', onScroll);
      removeEventListener('resize', onScroll);
    };
  }, [path]);

  // Scroll-Reveal นุ่มนวลทีละใบเมื่อเลื่อนหน้า (รองรับ reduce-motion อัตโนมัติ)
  useEffect(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('.rv'));
    if (!nodes.length) return;
    if (still || typeof IntersectionObserver === 'undefined') {
      nodes.forEach((n) => n.classList.add('in'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (en.isIntersecting) {
            en.target.classList.add('in');
            io.unobserve(en.target);
          }
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' },
    );
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [path, reviewsData.reviews.length]);

  const refresh = useCallback((force = true) => {
    const now = Date.now();
    if (!force && now - lastFetchRef.current < 15_000) return;
    lastFetchRef.current = now;
    api
      .bootstrap()
      .then((b) => {
        setPkgs(b.packages);
        setSettings(b.settings);
        setMediaMap(b.settings.media);
        if (Array.isArray(b.apps)) setAppsStore(b.apps);
        setReviewsData(b.reviews);
        setPkgErr(false);
        try {
          localStorage.setItem(BOOT_CACHE_KEY, JSON.stringify(b));
        } catch {}
      })
      .catch(() => setPkgErr(true));
  }, []);

  useEffect(() => {
    refresh(lastFetchRef.current === 0);
  }, [refresh, path]);

  useEffect(() => {
    if (!pkgErr) return;
    const timer = setTimeout(refresh, 2000);
    return () => clearTimeout(timer);
  }, [pkgErr, refresh]);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    setToast((msg) => {
      setToastMsg(msg);
      clearTimeout(t);
      t = setTimeout(() => setToastMsg(''), 2400);
    });
    return () => clearTimeout(t);
  }, []);

  const toggleMode = (e: React.MouseEvent<HTMLButtonElement>) => {
    const next = !isDarkNow();
    const theme = next ? 'dark' : 'light';
    const apply = () => {
      document.documentElement.dataset.theme = theme;
      try {
        localStorage.setItem('ellie-theme', theme);
      } catch {}
      setDark(next);
    };
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
    if (!still && doc.startViewTransition) {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const endR = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      const vt = doc.startViewTransition(apply);
      vt.ready
        .then(() => {
          document.documentElement.animate(
            { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endR}px at ${x}px ${y}px)`] },
            { duration: 480, easing: 'cubic-bezier(.22,.8,.24,1)', pseudoElement: '::view-transition-new(root)' },
          );
        })
        .catch(() => {});
      return;
    }
    apply();
  };

  const copyContact = (key: string, val: string) => {
    copy(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((cur) => (cur === key ? '' : cur)), 1600);
  };

  const onHeroGlow = (e: React.PointerEvent<HTMLElement>) => {
    if (still || e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--hx', `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
    e.currentTarget.style.setProperty('--hy', `${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`);
  };

  const onCheckoutCart = () => {
    navigate('/checkout');
  };

  const orderMatch = path.match(/^\/order\/([0-9a-f]{64})$/);
  const contact = settings?.contact ?? { line: '@399ucvyg', x: 'Kazjoch1', fb: 'Ellie Lyn' };

  const navLinks = (
    <>
      <a href="/" aria-current={path === '/' ? 'page' : undefined}>
        <NavIcon name="home" />
        <span>หน้าแรก</span>
      </a>
      <a href="/shop" aria-current={path === '/shop' ? 'page' : undefined}>
        <NavIcon name="cart" />
        <span>เลือกซื้อสินค้า</span>
        {cartCount > 0 && <b className="navBadge">{cartCount}</b>}
      </a>
      <a href="/orders" aria-current={path === '/orders' || !!orderMatch ? 'page' : undefined}>
        <NavIcon name="orders" />
        <span>ออเดอร์ของฉัน</span>
      </a>
      <a href="/guide" aria-current={path === '/guide' ? 'page' : undefined}>
        <NavIcon name="guide" />
        <span>วิธีใช้และกฎ</span>
      </a>
    </>
  );

  return (
    <>
      <div className="scrollBar" ref={scrollBarRef} aria-hidden="true" />
      <div className="aurora" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <Snow />
      <div className={'wrap' + (path === '/admin' ? ' adminWrap' : '')}>
        {settings?.store?.announcement && (
          <div className="announceBar" role="status">
            <Sticker name="bear-peek" size={28} className="inlineSticker" />
            <span>{settings.store.announcement}</span>
          </div>
        )}
        {settings?.store && !settings.store.isOpen && (
          <div className="storeClosedBanner" role="alert">
            <Sticker name="bear-sleep" size={44} className="inlineSticker" />
            <span>{settings.store.closedMessage || 'ร้านปิดรับออเดอร์ชั่วคราว ขออภัยในความไม่สะดวก'}</span>
          </div>
        )}
        {settings?.mockSlips && (
          <div className="demo">โหมดทดสอบบนเครื่อง: ใช้ตัวจำลองตรวจสลิป (จะปิดอัตโนมัติเมื่อขึ้นเว็บจริง)</div>
        )}
        <header>
          <a className="brand" href="/">
            <Logo />
            <span className="brandText">
              <b>Svip</b> <em>by Ellie Lyn</em>
            </span>
          </a>
          <nav className="topNav" aria-label="เมนูหลัก">
            {navLinks}
          </nav>
          <div className="headRight">
            <a className={'cartPillBtn' + (cartPop ? ' pop' : '')} href="/shop" aria-label="เปิดตะกร้าสินค้า">
              <NavIcon name="cart" />
              <span className="cartPillText">ตะกร้า</span>
              {cartCount > 0 && <b>{cartCount}</b>}
            </a>
            <button
              className="mode"
              onClick={toggleMode}
              aria-label={dark ? 'เปลี่ยนเป็นโหมดสว่าง' : 'เปลี่ยนเป็นโหมดมืด'}
              title={dark ? 'โหมดสว่าง' : 'โหมดมืด'}
            >
              <NavIcon name={dark ? 'sun' : 'moon'} />
            </button>
          </div>
        </header>

        <main key={path}>
          {path === '/' && (
            <>
              <section className="luxHero" onPointerMove={onHeroGlow}>
                <EdgeSticker name="bear-peek" pos="ledge-l" size={62} />
                <EdgeSticker name="mittens" pos="bl" size={50} hideMobile />
                <EdgeSticker name="bear-teacup" pos="br" size={56} hideMobile />
                <div className="heroSplit">
                  <div className="heroCopy">
                    <div className="heroMobileMascot" aria-hidden="true">
                      <Sticker name="bear-hug" size={84} float />
                    </div>
                    <span className="eyebrow">
                      <span className="dot" aria-hidden="true" />
                      24/7 Self-Service • {totalAvailable > 0 ? `พร้อมส่งทันที ${totalAvailable} บัญชี` : 'ส่งรหัสอัตโนมัติทันที'}
                    </span>

                    <p className="heroScript" aria-hidden="true">
                      Premium Photo Retouching Pass
                    </p>

                    <h1>
                      หนาวแค่ไหน
                      <br />
                      <span className="iceAccent">ก็กดซื้อได้ 24 ชั่วโมง</span>
                    </h1>

                    <p className="lead">
                      บริการเช่าแอปแต่งรูปพรีเมียมแบบอัตโนมัติ เลือกแพ็กเกจใส่ตะกร้า สแกนชำระเงิน แนบสลิป
                      แล้วรับเบอร์พร้อมรหัสเข้าใช้งานได้เองทันทีโดยไม่ต้องรอแอดมินตอบแชต
                    </p>

                    <div className="row heroCta">
                      <a className="btn lg" href="/shop">
                        เลือกซื้อแพ็กเกจ <NavIcon name="arrow" />
                      </a>
                      <a className="btn ghost lg" href="/guide">
                        วิธีเข้าใช้และกฎของร้าน
                      </a>
                    </div>
                  </div>

                  <div className="heroStage">
                    <div className="stageHalo" aria-hidden="true" />
                    <span className="floatTag t1" aria-hidden="true">
                      <i className="liveDot" /> ส่งรหัสอัตโนมัติทันที
                    </span>
                    <span className="floatTag t2" aria-hidden="true">
                      <NavIcon name="shield" /> ตู้เซฟเข้ารหัสปลอดภัย
                    </span>
                    <a className="atelierPass" href="/shop" aria-label="ดูแพ็กเกจทั้งหมดในร้าน">
                      <span className="passFoil" aria-hidden="true" />
                      <div className="passTop">
                        <span className="passChip">
                          <NavIcon name="sparkle" /> SVIP PASS
                        </span>
                        <span className="passCode">24H • AUTO</span>
                      </div>

                      <div className="passCenter">
                        <div className="passHeroArt">
                          <img
                            src={media.mascot || '/stickers/bear-hug.png'}
                            alt="Svip By Ellie Lyn Mascot"
                            className="passMainMascot"
                            draggable={false}
                          />
                        </div>
                        <div className="passIcons">
                          {(() => {
                            // กรองไอคอนซ้ำ (เช่น Xingtu SVIP และ Xingtu VIP ใช้ไอคอนเดียวกัน) เพื่อโชว์ไอคอนแอปที่ไม่ซ้ำสูงสุด 4 แอปบนบัตร Pass
                            const seenIcons = new Set<string>();
                            const distinctApps = apps.filter((a) => {
                              if (!a.active) return false;
                              const key = a.iconUrl || (a.id === 'xvip' || a.id === 'xsvip' ? 'xingtu' : a.id);
                              if (seenIcons.has(key)) return false;
                              seenIcons.add(key);
                              return true;
                            });
                            return distinctApps.slice(0, 4).map((a, i) => (
                              <span key={a.id} className={'passIcon appTile' + (i === 1 || distinctApps.length === 1 ? ' main' : '')} title={a.name}>
                                <AppIcon app={a.id} alt={a.name} />
                              </span>
                            ));
                          })()}
                        </div>
                        <p className="passTitle">
                          {apps.length > 3 ? `Meitu • 醒图 & +${apps.length - 3} Apps` : 'Meitu & 醒图 Xingtu'}
                        </p>
                        <small className="passSub">All-Day Self-Service Studio</small>
                      </div>

                      <div className="passFoot">
                        <div>
                          <small>MEMBER ACCESS</small>
                          <b>Ellie Lyn Studio</b>
                        </div>
                        <span className="passGo">
                          เลือกซื้อ <NavIcon name="arrow" />
                        </span>
                      </div>
                    </a>
                    <Sticker name="snowglobe" size={64} float className="heroCornerGlobe" />
                  </div>
                </div>

                <dl className="luxStats">
                  <div className="statPill">
                    <span className="statIcon" aria-hidden="true">
                      <NavIcon name="sparkle" />
                    </span>
                    <div>
                      <dt>24 Hours</dt>
                      <dd>เปิดรับออเดอร์และส่งรหัสตลอดวัน</dd>
                    </div>
                  </div>
                  <div className="statPill">
                    <span className="statIcon" aria-hidden="true">
                      <NavIcon name="bolt" />
                    </span>
                    <div>
                      <dt>Auto Slip</dt>
                      <dd>ตรวจยอดโอนและจ่ายบัญชีอัตโนมัติ</dd>
                    </div>
                  </div>
                  <div className="statPill">
                    <span className="statIcon" aria-hidden="true">
                      <NavIcon name="shield" />
                    </span>
                    <div>
                      <dt>20 Mins</dt>
                      <dd>รับประกันเคลมภายใน 20 นาทีแรก</dd>
                    </div>
                  </div>
                </dl>
              </section>

              <HeroShowcase pkgs={pkgs} />

              <section className="section">
                <div className="sectionHead">
                  <span className="kicker">How It Works</span>
                  <h2>รับรหัสเข้าใช้งานง่ายๆ ใน 4 ขั้นตอน</h2>
                  <AtelierRule />
                </div>
                <ol className="flow">
                  <li className="rv">
                    <EdgeSticker name="ice-heart" pos="tl" size={34} hideMobile />
                    <div className="flowHead">
                      <span className="stepNo">01</span>
                      <Sticker name="mittens" size={46} className="flowSticker" />
                    </div>
                    <h3>เลือกใส่ตะกร้า</h3>
                    <p>เลือกแอปและระยะเวลาที่ต้องการในหน้าเลือกซื้อสินค้า สั่งคละหลายรายการในครั้งเดียวได้</p>
                  </li>
                  <li className="rv">
                    <div className="flowHead">
                      <span className="stepNo">02</span>
                      <Sticker name="ice-teacup" size={50} className="flowSticker" />
                    </div>
                    <h3>สแกนชำระเงิน</h3>
                    <p>ระบบล็อกจองบัญชีไว้ให้ทันที โอนเงินตามยอดรวมของออเดอร์เพียงครั้งเดียว</p>
                  </li>
                  <li className="rv">
                    <div className="flowHead">
                      <span className="stepNo">03</span>
                      <Sticker name="snowglobe" size={46} className="flowSticker" />
                    </div>
                    <h3>แนบรูปสลิป</h3>
                    <p>อัปโหลดสลิปธนาคาร ระบบตรวจสอบยอดและเลขอ้างอิงฝั่งเซิร์ฟเวอร์อย่างปลอดภัย</p>
                  </li>
                  <li className="rv">
                    <EdgeSticker name="bear-peek" pos="br" size={46} hideMobile />
                    <div className="flowHead">
                      <span className="stepNo">04</span>
                      <Sticker name="bear-icecubes" size={48} className="flowSticker" />
                    </div>
                    <h3>ปัดน้ำแข็งรับรหัส</h3>
                    <p>ละลายน้ำแข็งเพื่อดูเบอร์โทรและรหัสผ่าน พร้อมคัดลอกเข้าใช้งานแอปได้ทันที</p>
                  </li>
                </ol>
              </section>

              {reviewsData.reviews.length > 0 && (
                <section className="section">
                  <div className="sectionHead">
                    <Sticker name="ice-heart" size={52} float />
                    <span className="kicker">
                      Verified Reviews • ★ {reviewsData.avg.toFixed(1)} ({reviewsData.count} รีวิวจากผู้ซื้อจริง)
                    </span>
                    <h2>เสียงจากลูกค้าที่ใช้งานจริง</h2>
                    <AtelierRule />
                  </div>
                  <div className="reviewGrid">
                    {reviewsData.reviews.slice(0, 6).map((r, idx) => (
                      <article className="reviewCard rv" key={r.id}>
                        {idx === 0 && <EdgeSticker name="ice-heart" pos="tr" size={36} />}
                        {idx === 1 && <EdgeSticker name="bear-peek" pos="br" size={46} hideMobile />}
                        <div className="reviewTop">
                          <span className="reviewStars" aria-label={`${r.rating} จาก 5 ดาว`}>
                            {'★'.repeat(r.rating)}
                            {'☆'.repeat(5 - r.rating)}
                          </span>
                          <span className="reviewPkg">{r.packageLabel}</span>
                        </div>
                        <p className="reviewComment">“{r.comment}”</p>
                        <div className="reviewMeta">
                          <b>{r.customerName}</b>
                          <span className="pill ok" style={{ fontSize: '.72rem', padding: '2px 8px' }}>
                            ผู้ซื้อจริง
                          </span>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              )}

              <section className="closingCta rv">
                <EdgeSticker name="bear-sleep" pos="tl" size={66} />
                <EdgeSticker name="ice-heart" pos="tr" size={46} />
                <EdgeSticker name="bear-teacup" pos="br" size={56} hideMobile />
                <EdgeSticker name="mittens" pos="bl" size={50} hideMobile />
                <div className="closingStickerWrap" aria-hidden="true">
                  <Sticker name="bear-heart" size={102} float />
                </div>
                <span className="kicker">Ready Anytime, Day or Night</span>
                <h2>พร้อมรับรหัสแต่งรูปพรีเมียมได้ทันที</h2>
                <p className="lead">
                  เลือกแอปและจำนวนวันที่ต้องการใส่ตะกร้า ชำระเงินครั้งเดียว รับเบอร์และรหัสผ่านเข้าใช้งานเองได้ทันทีตลอด 24 ชั่วโมง
                </p>
                <div className="row" style={{ justifyContent: 'center', marginTop: 4 }}>
                  <a className="btn lg" href="/shop">
                    ไปหน้าเลือกซื้อสินค้า <NavIcon name="arrow" />
                  </a>
                  <a className="btn ghost lg" href="/orders">
                    เช็กออเดอร์ของฉัน
                  </a>
                </div>
              </section>
            </>
          )}
          {path === '/shop' && <ShopPage pkgs={pkgs} onCheckoutCart={onCheckoutCart} />}
          <Suspense fallback={<section className="panel" style={{ alignItems: 'center', textAlign: 'center' }}><p className="lead">กำลังเปิดหน้า...</p></section>}>
            {path === '/checkout' && <Checkout packageId={null} pkgs={pkgs} settings={settings} onRefreshPackages={() => refresh(true)} />}
            {path === '/orders' && <OrdersPage settings={settings} />}
            {orderMatch && <OrderTokenPage token={orderMatch[1]} pkgs={pkgs} settings={settings} onRefreshPackages={() => refresh(true)} />}
            {path === '/guide' && <GuidePage settings={settings} />}
            {path === '/admin' && <AdminPage onRefreshPublic={() => refresh(true)} />}
          </Suspense>
          {!['/', '/shop', '/checkout', '/orders', '/guide', '/admin'].includes(path) && !orderMatch && (
            <section className="panel" style={{ alignItems: 'center', textAlign: 'center' }}>
              <h2>ไม่พบหน้านี้</h2>
              <a className="btn" href="/">
                กลับหน้าแรก
              </a>
            </section>
          )}
        </main>

        <footer>
          <EdgeSticker name="bear-sleep" pos="ledge-r" size={62} />
          <div className="footBrand">
            <span className="footTitle">
              <Sticker name="ice-heart" size={26} className="inlineSticker" />
              <b>Svip</b> <em>by Ellie Lyn</em>
            </span>
            <p>บริการเช่าแอปแต่งรูปพรีเมียมอัตโนมัติ 24 ชั่วโมง • แตะปุ่มเพื่อคัดลอกช่องทางติดต่อร้าน</p>
            <span className="footTrust">✦ Encrypted Account Vault • Auto Slip Verification • 20-Min Claim Guarantee</span>
          </div>
          <div className="contact">
            <button className={copiedKey === 'line' ? 'copied' : ''} onClick={() => copyContact('line', contact.line)}>
              <NavIcon name={copiedKey === 'line' ? 'check' : 'copy'} /> {copiedKey === 'line' ? 'คัดลอก LINE แล้ว' : `LINE ${contact.line}`}
            </button>
            <button className={copiedKey === 'x' ? 'copied' : ''} onClick={() => copyContact('x', contact.x)}>
              <NavIcon name={copiedKey === 'x' ? 'check' : 'copy'} /> {copiedKey === 'x' ? 'คัดลอก X แล้ว' : `X ${contact.x}`}
            </button>
            <button className={copiedKey === 'fb' ? 'copied' : ''} onClick={() => copyContact('fb', contact.fb)}>
              <NavIcon name={copiedKey === 'fb' ? 'check' : 'copy'} /> {copiedKey === 'fb' ? 'คัดลอก FB แล้ว' : `FB ${contact.fb}`}
            </button>
            <a href="/admin" className="stealthAdmin" aria-label="Ellie Studio">
              <NavIcon name="sparkle" />
            </a>
          </div>
        </footer>
      </div>
      {path !== '/admin' && (
        <nav className="bottomNav" aria-label="เมนูหลักบนมือถือ">
          {navLinks}
        </nav>
      )}
      <div id="toast" role="status" hidden={!toastMsg}>
        {toastMsg}
      </div>
    </>
  );
}
