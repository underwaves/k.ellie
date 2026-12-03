import { Fragment, useEffect, useRef, useState } from 'react';
import { appOf, type MediaSlot } from '../../shared/catalog';
import { AppIcon, Bear, EdgeSticker, Sticker } from '../components/Art';
import { api, type AdminAppSummary } from '../lib/api';
import { setAppsStore } from '../lib/media';
import { navigate, useSearch } from '../lib/router';
import { dur, copy, toast, when } from '../lib/ui';
import { AdminAppsManager } from './AdminApps';
import { AdminGuideForm } from './AdminGuide';
import { AdminDeliveryFieldsForm } from './AdminDeliveryFields';

type Tab = 'apps' | 'stock' | 'orders' | 'coupons' | 'reviews' | 'price' | 'reject' | 'audit' | 'settings' | 'manual';

const ADMIN_ORDER_STATUS: Record<string, string> = {
  pending_payment: 'รอชำระเงิน',
  manual_review: 'รอตรวจสลิป',
  claim_open: 'ขอเคลม',
  delivered: 'ส่งแล้ว',
  claim_closed: 'ปิดเคลมแล้ว',
  rejected: 'สลิปไม่ผ่าน',
  cancelled: 'ยกเลิกแล้ว',
};

export function AdminPage({ onRefreshPublic }: { onRefreshPublic: () => void }) {
  const [me, setMe] = useState<{ email: string } | null | undefined>(undefined);
  const [hasAdmin, setHasAdmin] = useState<boolean>(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [loginErr, setLoginErr] = useState('');
  const [busy, setBusy] = useState(false);

  const search = useSearch();
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(window.location.search).get('app') ? 'apps' : 'apps'));
  const [dash, setDash] = useState({ salesToday: 0, ordersToday: 0, available: 0, openClaims: 0, manualReview: 0 });
  const [analytics, setAnalytics] = useState<{
    days: { label: string; revenue: number; orders: number }[];
    last30Days: { orders: number; revenue: number; discount: number };
    topPackages: { name: string; orders: number; revenue: number }[];
  } | null>(null);
  const [stock, setStock] = useState<any[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [orderFilter, setOrderFilter] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [coupons, setCoupons] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [rejects, setRejects] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [cfg, setCfg] = useState<any>(null);
  const [appList, setAppList] = useState<AdminAppSummary[]>([]);

  // ฟอร์มสร้างคูปอง
  const [cCode, setCCode] = useState('');
  const [cType, setCType] = useState<'fixed' | 'percent'>('fixed');
  const [cValue, setCValue] = useState('10');
  const [cMin, setCMin] = useState('0');
  const [cMax, setCMax] = useState('50');
  const [cExpDays, setCExpDays] = useState('30');

  // ฟอร์มเพิ่ม/ดู/แก้ไขบัญชีแยกตามแพ็กเกจ
  const [showAddForm, setShowAddForm] = useState(false);
  const [countryCode, setCountryCode] = useState('');
  const [phone, setPhone] = useState('');
  const [pass, setPass] = useState('');
  const [slotCount, setSlotCount] = useState('1');
  const [bulk, setBulk] = useState('');
  const [bulkMode, setBulkMode] = useState(false);
  const [accFilter, setAccFilter] = useState<'all' | 'available' | 'reserved' | 'sold' | 'disabled'>('all');
  const [revealedPw, setRevealedPw] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCountryCode, setEditCountryCode] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editPass, setEditPass] = useState('');
  const [claimTarget, setClaimTarget] = useState<Record<string, string>>({});
  const panelRef = useRef<HTMLElement>(null);

  const stockCountryCodeEnabled = (appId: string) =>
    cfg?.deliveryFields?.[appId]?.countryCode?.enabled ?? /meitu/i.test(`${appId} ${appOf(appId).name}`);

  const stockPasswordEnabled = (appId: string) =>
    cfg?.deliveryFields?.[appId]?.password.enabled ?? !/xvip|xsvip|xingtu|醒图/i.test(`${appId} ${appOf(appId).name}`);

  useEffect(() => {
    if (new URLSearchParams(search).get('app')) {
      setTab('apps');
    }
  }, [search]);

  const loadAll = async () => {
    const [d, an, apList, s, o, cp, rv, r, al, st] = await Promise.all([
      api.admin.dashboard(),
      api.admin.analytics(),
      api.admin.apps(),
      api.admin.stock(),
      api.admin.orders(orderFilter || undefined, orderSearch.trim() || undefined),
      api.admin.coupons(),
      api.admin.reviews(),
      api.admin.rejected(),
      api.admin.auditLogs(),
      api.admin.settings(),
    ]);
    setAppsStore(apList);
    setAppList(apList);
    setDash(d);
    setAnalytics(an);
    setStock(s);
    setOrders(o);
    setCoupons(cp);
    setReviews(rv);
    setRejects(r);
    setAuditLogs(al);
    setCfg(st);
  };

  useEffect(() => {
    api.admin
      .status()
      .then((r) => {
        setHasAdmin(r.hasAdmin);
        setMe(r.admin);
        if (r.admin) return loadAll();
      })
      .catch(() => setMe(null));
  }, []);

  useEffect(() => {
    if (!me) return;
    const t = setTimeout(() => {
      api.admin.orders(orderFilter || undefined, orderSearch.trim() || undefined).then(setOrders).catch(() => {});
    }, 220);
    return () => clearTimeout(t);
  }, [orderFilter, orderSearch, me]);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 10) {
      setLoginErr('รหัสผ่านต้องยาวอย่างน้อย 10 ตัวอักษร');
      return;
    }
    if (password !== confirmPw) {
      setLoginErr('รหัสผ่านทั้งสองช่องไม่ตรงกัน');
      return;
    }
    setBusy(true);
    setLoginErr('');
    try {
      const r = await api.admin.bootstrap(email, password);
      setHasAdmin(true);
      setMe(r.admin);
      setPassword('');
      setConfirmPw('');
      toast('สร้างบัญชีเจ้าของร้านเรียบร้อยแล้ว');
      await loadAll();
    } catch (err: any) {
      setLoginErr(err.message || 'ตั้งค่าไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setLoginErr('');
    try {
      const r = await api.admin.login(email, password);
      setMe(r.admin);
      setPassword('');
      await loadAll();
    } catch (err: any) {
      setLoginErr(err.message || 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await api.admin.logout();
    setMe(null);
  };

  const openPackage = async (pid: string, openAdd = false) => {
    if (expanded === pid && !openAdd) {
      setExpanded(null);
      setShowAddForm(false);
      setEditingId(null);
      return;
    }
    setExpanded(pid);
    setShowAddForm(openAdd);
    setAccFilter('all');
    setEditingId(null);
    setRevealedPw({});
    setAccounts(await api.admin.accounts(pid));
  };

  const handleAddAccount = async (e: React.FormEvent, targetPkgId: string) => {
    e.preventDefault();
    try {
      const target = stock.find((item) => item.id === targetPkgId);
      const ccEnabled = target ? stockCountryCodeEnabled(target.appId) : false;
      const passwordEnabled = target ? stockPasswordEnabled(target.appId) : true;
      const count = Math.max(1, Math.min(500, Math.round(Number(slotCount) || 1)));
      const r = await api.admin.addAccounts(
        bulkMode
          ? { packageId: targetPkgId, bulk }
          : {
              packageId: targetPkgId,
              countryCode: ccEnabled ? countryCode.trim() : '',
              phone,
              password: passwordEnabled ? pass : '',
              count,
            },
      );
      setCountryCode('');
      setPhone('');
      setPass('');
      setSlotCount('1');
      setBulk('');
      toast(`เพิ่มเข้าสต็อกแล้ว ${r.added} สิทธิ์/บัญชี`);
      await loadAll();
      onRefreshPublic();
      setAccounts(await api.admin.accounts(targetPkgId));
    } catch (err: any) {
      toast(err.message);
    }
  };

  const revealAccountPw = async (id: string) => {
    if (revealedPw[id]) {
      setRevealedPw((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    try {
      const res = await api.admin.accountPassword(id);
      setRevealedPw((prev) => ({ ...prev, [id]: res.password }));
    } catch (err: any) {
      toast(err.message);
    }
  };

  const startEditAccount = (a: any) => {
    setEditingId(a.id);
    setEditCountryCode(a.country_code ?? '');
    setEditPhone(a.phone);
    setEditPass('');
  };

  const saveEditAccount = async (id: string) => {
    try {
      await api.admin.updateAccount(id, {
        countryCode: editCountryCode.trim(),
        phone: editPhone.trim(),
        password: editPass.trim() || undefined,
      });
      toast('บันทึกการแก้ไขบัญชีแล้ว');
      setEditingId(null);
      setEditPass('');
      setRevealedPw((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      if (expanded) setAccounts(await api.admin.accounts(expanded));
      await loadAll();
    } catch (err: any) {
      toast(err.message);
    }
  };

  const toggleAccount = async (id: string, cur: string) => {
    try {
      await api.admin.setAccount(id, cur === 'disabled' ? 'available' : 'disabled');
      if (expanded) setAccounts(await api.admin.accounts(expanded));
      await loadAll();
      onRefreshPublic();
    } catch (err: any) {
      toast(err.message);
    }
  };

  const savePrice = async (id: string, val: string, prev: number) => {
    const v = Math.round(Number(val));
    if (!v || v < 1) {
      toast('ราคาต้องมากกว่า 0');
      return;
    }
    if (v === prev) return;
    try {
      await api.admin.setPrice(id, v);
      toast('บันทึกราคาแล้ว');
      await loadAll();
      onRefreshPublic();
    } catch (err: any) {
      toast(err.message);
    }
  };

  const deleteAccount = async (id: string, phoneNum: string) => {
    if (!window.confirm(`ยืนยันลบบัญชี ${phoneNum} ออกจากสต็อก?`)) return;
    try {
      await api.admin.deleteAccount(id);
      toast('ลบบัญชีออกจากสต็อกแล้ว');
      if (expanded) setAccounts(await api.admin.accounts(expanded));
      await loadAll();
      onRefreshPublic();
    } catch (err: any) {
      toast(err.message);
    }
  };

  if (me === undefined) {
    return (
      <section className="panel login">
        <p className="lead">กำลังตรวจสิทธิ์...</p>
      </section>
    );
  }

  if (!me && !hasAdmin) {
    return (
      <section className="panel login">
        <EdgeSticker name="ice-heart" pos="tr" size={44} />
        <EdgeSticker name="mittens" pos="bl" size={46} hideMobile />
        <div style={{ width: 108, marginInline: 'auto' }}>
          <Bear t={3} />
        </div>
        <div style={{ textAlign: 'center' }}>
          <h1>ตั้งค่าเจ้าของร้านครั้งแรก</h1>
          <p className="lead" style={{ fontSize: '.9rem' }}>
            กำหนดอีเมลและรหัสผ่านแอดมินเพื่อเริ่มใช้งานระบบหลังบ้าน (ตั้งได้ครั้งเดียวเท่านั้น)
          </p>
        </div>
        {loginErr && (
          <p className="msg bad" role="alert">
            {loginErr}
          </p>
        )}
        <form onSubmit={handleBootstrap} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            อีเมลแอดมิน
            <input type="email" required autoComplete="username" placeholder="owner@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            รหัสผ่าน (อย่างน้อย 10 ตัวอักษร)
            <input type="password" required minLength={10} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <label className="field">
            ยืนยันรหัสผ่านอีกครั้ง
            <input type="password" required minLength={10} autoComplete="new-password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} />
          </label>
          <button className="btn" disabled={busy}>
            {busy ? 'กำลังสร้างบัญชี...' : 'สร้างบัญชีแอดมินและเข้าสู่ระบบ'}
          </button>
        </form>
      </section>
    );
  }

  if (!me) {
    return (
      <section className="panel login">
        <EdgeSticker name="ice-heart" pos="tr" size={44} />
        <EdgeSticker name="bear-sleep" pos="bl" size={52} hideMobile />
        <div style={{ width: 108, marginInline: 'auto' }}>
          <Bear t={2} />
        </div>
        <div style={{ textAlign: 'center' }}>
          <h1>เข้าสู่ระบบหลังบ้าน</h1>
          <p className="lead" style={{ fontSize: '.9rem' }}>เฉพาะเจ้าของร้าน Svip By Ellie Lyn</p>
        </div>
        {loginErr && (
          <p className="msg bad" role="alert">
            {loginErr}
          </p>
        )}
        <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            อีเมลแอดมิน
            <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            รหัสผ่าน
            <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <button className="btn" disabled={busy}>
            {busy ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
          </button>
        </form>
      </section>
    );
  }

  const tabs: [Tab, string][] = [
    ['apps', 'จัดการแอป'],
    ['stock', 'สต็อกบัญชี'],
    ['orders', `ออเดอร์${dash.manualReview ? ` (${dash.manualReview})` : ''}`],
    ['coupons', `คูปอง (${coupons.length})`],
    ['reviews', `รีวิว (${reviews.length})`],
    ['price', 'ราคา & แพ็กเกจ'],
    ['reject', 'สลิปไม่ผ่าน'],
    ['audit', 'ประวัติแอดมิน'],
    ['settings', 'ตั้งค่าร้าน'],
    ['manual', 'คู่มือใช้งาน'],
  ];

  const maxRev = Math.max(1, ...(analytics?.days.map((d) => d.revenue) ?? [1]));

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row" style={{ gap: 12 }}>
          <Sticker name="bear-peek" size={54} />
          <div>
            <h1>หลังบ้านร้าน</h1>
            <p className="lead">{me.email}</p>
          </div>
        </div>
        <button className="btn sm ghost" onClick={handleLogout}>
          ออกจากระบบ
        </button>
      </div>

      <div className="stats">
        <div className="stat">
          ยอดขายวันนี้<b>{dash.salesToday} บาท</b>
        </div>
        <div className="stat">
          ออเดอร์วันนี้<b>{dash.ordersToday}</b>
        </div>
        <div className="stat">
          บัญชีพร้อมขาย<b>{dash.available}</b>
        </div>
        <div className="stat">
          รอตรวจเคลม / สลิป
          <b>
            {dash.openClaims} / {dash.manualReview}
          </b>
        </div>
      </div>

      {analytics && (
        <div className="analyticsGrid">
          <div className="analyticsCard">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <b>ยอดขาย 7 วันล่าสุด</b>
              <span className="muted" style={{ fontSize: '.82rem' }}>
                30 วัน: {analytics.last30Days.revenue.toLocaleString()} ฿ ({analytics.last30Days.orders} ออเดอร์)
              </span>
            </div>
            <div className="barChart">
              {analytics.days.map((d) => (
                <div className="barCol" key={d.label} title={`${d.label}: ${d.revenue} บาท (${d.orders} ออเดอร์)`}>
                  <span className="barVal">{d.revenue > 0 ? `${d.revenue}` : ''}</span>
                  <div className="barTrack">
                    <i style={{ height: `${Math.max(4, Math.round((d.revenue / maxRev) * 100))}%` }} />
                  </div>
                  <span className="barLbl">{d.label}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="analyticsCard">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <b>แพ็กเกจขายดี</b>
              <a className="btn sm ghost" href="/api/admin/orders/export" download="svip-ellie-orders.csv">
                Export CSV
              </a>
            </div>
            {analytics.topPackages.length ? (
              <ul className="topPkgList">
                {analytics.topPackages.map((p) => (
                  <li key={p.name}>
                    <span>{p.name}</span>
                    <b>
                      {p.orders} ออเดอร์ • {p.revenue.toLocaleString()} ฿
                    </b>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted" style={{ fontSize: '.86rem' }}>
                ยังไม่มียอดขายย้อนหลัง
              </p>
            )}
          </div>
        </div>
      )}

      <div className="tabs">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            className={'btn sm ' + (k === tab ? '' : 'ghost')}
            onClick={() => {
              if (new URLSearchParams(window.location.search).get('app')) {
                navigate('/admin');
              }
              setTab(k);
              requestAnimationFrame(() => {
                const el = panelRef.current;
                if (el && el.getBoundingClientRect().top < 76) {
                  window.scrollTo({ top: Math.max(0, window.scrollY + el.getBoundingClientRect().top - 88), behavior: 'smooth' });
                }
              });
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <section className="panel" ref={panelRef}>
        {tab === 'apps' && (
          <AdminAppsManager
            deliveryFields={cfg?.deliveryFields ?? {}}
            onChanged={async () => {
              await loadAll();
              onRefreshPublic();
            }}
          />
        )}

        {tab === 'stock' && (
          <>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <h2>จัดการสต็อกบัญชีแต่ละแพ็กเกจ</h2>
                <p className="lead" style={{ fontSize: '.88rem' }}>
                  กดปุ่ม <b>+ เพิ่มบัญชี</b> หรือ <b>ดูบัญชีทั้งหมด</b> ในแต่ละแพ็กเกจ เพื่อเพิ่ม ดูรหัส แก้ไข ปิด/เปิด หรือลบบัญชีได้ทันที
                </p>
              </div>
              <button type="button" className="btn sm ghost" onClick={() => setTab('apps')}>
                + เพิ่ม / แก้ไขแอป
              </button>
              <button type="button" className="btn sm ghost" onClick={() => setTab('settings')}>
                อัปโหลดรูปไอคอนแอป / โลโก้ร้าน
              </button>
            </div>

            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>แพ็กเกจ</th>
                    <th>พร้อมขาย</th>
                    <th>จอง / ขายแล้ว</th>
                    <th>สถานะ</th>
                    <th>จัดการบัญชี</th>
                  </tr>
                </thead>
                <tbody>
                  {stock.map((x) => {
                    const totalInPkg = (x.available ?? 0) + (x.reserved ?? 0) + (x.sold ?? 0) + (x.disabled ?? 0);
                    const filteredAccounts =
                      accFilter === 'all' ? accounts : accounts.filter((a) => a.status === accFilter);
                    return (
                      <Fragment key={x.id}>
                        <tr>
                          <td>
                            <b>
                              {appOf(x.appId).name} {dur(x.days)}
                            </b>
                          </td>
                          <td>
                            {x.available}
                            <span className="meter">
                              <i style={{ width: Math.min(100, x.available * 20) + '%' }} />
                            </span>
                          </td>
                          <td>
                            {x.reserved} / {x.sold}
                          </td>
                          <td>
                            <span className={'pill ' + (x.available === 0 ? 'bad' : x.available < 3 ? 'warn' : 'ok')}>
                              {x.available === 0 ? 'หมด' : x.available < 3 ? 'ใกล้หมด' : 'พร้อมขาย'}
                            </span>
                          </td>
                          <td>
                            <div className="row" style={{ gap: 6 }}>
                              <button
                                type="button"
                                className="btn sm"
                                onClick={() => openPackage(x.id, true)}
                              >
                                + เพิ่มบัญชี
                              </button>
                              <button
                                type="button"
                                className="btn sm ghost"
                                onClick={() => openPackage(x.id, false)}
                              >
                                {expanded === x.id ? 'ซ่อนรายการ' : `ดูบัญชีทั้งหมด (${totalInPkg})`}
                              </button>
                            </div>
                          </td>
                        </tr>
                        {expanded === x.id && (
                          <tr className="sub">
                            <td colSpan={5}>
                              <div className="pkgDrawer">
                                <div className="pkgDrawerHead">
                                  <div>
                                    <b>
                                      {appOf(x.appId).name} {dur(x.days)}
                                    </b>
                                    <span className="muted" style={{ fontSize: '.82rem', marginLeft: 10 }}>
                                      พร้อมขาย {x.available} • จอง {x.reserved} • ขายแล้ว {x.sold} • ปิดใช้งาน {x.disabled}
                                    </span>
                                  </div>
                                  <div className="row" style={{ gap: 8 }}>
                                    <button
                                      type="button"
                                      className={'btn sm ' + (showAddForm ? 'ghost' : '')}
                                      onClick={() => setShowAddForm((v) => !v)}
                                    >
                                      {showAddForm ? 'ซ่อนฟอร์มเพิ่ม' : '+ เพิ่มบัญชีในแพ็กเกจนี้'}
                                    </button>
                                    <button
                                      type="button"
                                      className="linkbtn"
                                      onClick={() => {
                                        setExpanded(null);
                                        setShowAddForm(false);
                                        setEditingId(null);
                                      }}
                                    >
                                      ปิด
                                    </button>
                                  </div>
                                </div>

                                {showAddForm && (
                                  <form className="inlineForm" onSubmit={(e) => handleAddAccount(e, x.id)}>
                                    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                                      <b style={{ fontSize: '.9rem' }}>
                                        เพิ่มบัญชีใหม่เข้า {appOf(x.appId).name} {dur(x.days)}
                                      </b>
                                      <button
                                        type="button"
                                        className="linkbtn"
                                        onClick={() => setBulkMode((v) => !v)}
                                      >
                                        {bulkMode ? 'สลับเป็นเพิ่มทีละบัญชี' : 'เพิ่มหลายบัญชีพร้อมกัน'}
                                      </button>
                                    </div>
                                    <div className="formgrid">
                                      {bulkMode ? (
                                        <label className="field" style={{ gridColumn: '1 / -1' }}>
                                          รายการ (1 บรรทัดต่อ 1 สิทธิ์{' '}
                                          {stockPasswordEnabled(x.appId)
                                            ? stockCountryCodeEnabled(x.appId)
                                              ? 'รูปแบบ รหัสประเทศ,เบอร์,รหัสผ่าน เช่น +852,60791106,pass1234'
                                              : 'รูปแบบ เบอร์,รหัสผ่าน'
                                            : 'ใส่ลิงก์ 1 รายการต่อบรรทัด'}{' '}
                                          • วางเบอร์ซ้ำได้ตามจำนวนคนที่เข้าได้)
                                          <textarea
                                            rows={3}
                                            value={bulk}
                                            onChange={(e) => setBulk(e.target.value)}
                                            placeholder={
                                              stockPasswordEnabled(x.appId)
                                                ? stockCountryCodeEnabled(x.appId)
                                                  ? '+852,60791106,pass1234'
                                                  : '0812345678,pass1234'
                                                : 'https://example.com/login'
                                            }
                                            required
                                          />
                                        </label>
                                      ) : (
                                        <>
                                          {stockCountryCodeEnabled(x.appId) && (
                                            <label className="field">
                                              รหัสประเทศ (เช่น +852)
                                              <input
                                                type="text"
                                                maxLength={16}
                                                placeholder="เช่น +852"
                                                value={countryCode}
                                                onChange={(e) => setCountryCode(e.target.value)}
                                              />
                                            </label>
                                          )}
                                          <label className="field">
                                            {stockPasswordEnabled(x.appId) ? 'เบอร์โทรเข้าสู่ระบบ' : 'ลิงก์รับเบอร์และรหัส'}
                                            <input
                                              type="text"
                                              maxLength={500}
                                              placeholder={
                                                stockPasswordEnabled(x.appId)
                                                  ? stockCountryCodeEnabled(x.appId)
                                                    ? 'เช่น 60791106'
                                                    : 'เช่น 0812345678'
                                                  : 'https://example.com/login'
                                              }
                                              value={phone}
                                              onChange={(e) => setPhone(e.target.value)}
                                              required
                                            />
                                          </label>
                                          {stockPasswordEnabled(x.appId) && (
                                            <label className="field">
                                              รหัสผ่าน (เข้ารหัสก่อนเก็บ)
                                              <input
                                                type="text"
                                                maxLength={100}
                                                placeholder="รหัสผ่านของบัญชี"
                                                value={pass}
                                                onChange={(e) => setPass(e.target.value)}
                                                required
                                              />
                                            </label>
                                          )}
                                          <label className="field">
                                            จำนวนคนที่เข้าได้ (สิทธิ์)
                                            <input
                                              type="number"
                                              min={1}
                                              max={500}
                                              value={slotCount}
                                              onChange={(e) => setSlotCount(e.target.value)}
                                              required
                                            />
                                          </label>
                                        </>
                                      )}
                                      <button className="btn sm">บันทึกเข้าสต็อก</button>
                                    </div>
                                  </form>
                                )}

                                {accounts.length > 0 && (
                                  <div className="claimChips">
                                    {(
                                      [
                                        ['all', `ทั้งหมด (${accounts.length})`],
                                        ['available', `พร้อมขาย (${accounts.filter((a) => a.status === 'available').length})`],
                                        ['reserved', `จองอยู่ (${accounts.filter((a) => a.status === 'reserved').length})`],
                                        ['sold', `ขายแล้ว (${accounts.filter((a) => a.status === 'sold').length})`],
                                        ['disabled', `ปิดใช้งาน (${accounts.filter((a) => a.status === 'disabled').length})`],
                                      ] as const
                                    ).map(([k, lbl]) => (
                                      <button
                                        key={k}
                                        type="button"
                                        className={'chipBtn' + (accFilter === k ? ' on' : '')}
                                        onClick={() => setAccFilter(k)}
                                      >
                                        {lbl}
                                      </button>
                                    ))}
                                  </div>
                                )}

                                {filteredAccounts.length ? (
                                  <div className="scroll">
                                    <table>
                                      <thead>
                                        <tr>
                                          <th>เบอร์โทร</th>
                                          <th>รหัสผ่าน</th>
                                          <th>สถานะ</th>
                                          <th>ออเดอร์</th>
                                          <th>จัดการ</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {filteredAccounts.map((a) => {
                                          const isEditing = editingId === a.id;
                                          const editable = a.status === 'available' || a.status === 'disabled';
                                          const pw = revealedPw[a.id];
                                          return (
                                            <tr key={a.id}>
                                              <td>
                                                {isEditing ? (
                                                  <div className="row" style={{ gap: 6 }}>
                                                    {(stockCountryCodeEnabled(x.appId) || !!editCountryCode) && (
                                                      <input
                                                        type="text"
                                                        maxLength={16}
                                                        placeholder="+852"
                                                        value={editCountryCode}
                                                        onChange={(e) => setEditCountryCode(e.target.value)}
                                                        style={{ width: 84, padding: '6px 10px' }}
                                                      />
                                                    )}
                                                    <input
                                                      type="text"
                                                      maxLength={500}
                                                      value={editPhone}
                                                      onChange={(e) => setEditPhone(e.target.value)}
                                                      style={{ minWidth: 135, padding: '6px 10px' }}
                                                    />
                                                  </div>
                                                ) : (
                                                  <b>
                                                    {a.country_code ? (
                                                      <>
                                                        <span className="pill ok" style={{ marginRight: 6 }}>
                                                          {a.country_code}
                                                        </span>
                                                        {a.phone}
                                                      </>
                                                    ) : (
                                                      a.phone
                                                    )}
                                                  </b>
                                                )}
                                              </td>
                                              <td>
                                                {isEditing ? (
                                                  <input
                                                    type="text"
                                                    maxLength={100}
                                                    placeholder="รหัสใหม่ (เว้นว่างถ้าไม่เปลี่ยน)"
                                                    value={editPass}
                                                    onChange={(e) => setEditPass(e.target.value)}
                                                    style={{ minWidth: 165, padding: '6px 10px' }}
                                                  />
                                                ) : (
                                                  <div className="pwdCell">
                                                    <code>{pw ?? '••••••••'}</code>
                                                    <button
                                                      type="button"
                                                      className="linkbtn"
                                                      onClick={() => revealAccountPw(a.id)}
                                                    >
                                                      {pw ? 'ซ่อน' : 'ดูรหัส'}
                                                    </button>
                                                    {pw && (
                                                      <button
                                                        type="button"
                                                        className="linkbtn"
                                                        onClick={() => copy(pw)}
                                                      >
                                                        คัดลอก
                                                      </button>
                                                    )}
                                                  </div>
                                                )}
                                              </td>
                                              <td>
                                                <span
                                                  className={
                                                    'pill ' +
                                                    (a.status === 'available'
                                                      ? 'ok'
                                                      : a.status === 'disabled'
                                                        ? 'bad'
                                                        : 'warn')
                                                  }
                                                >
                                                  {a.status === 'available'
                                                    ? 'พร้อมขาย'
                                                    : a.status === 'reserved'
                                                      ? 'จองอยู่'
                                                      : a.status === 'sold'
                                                        ? 'ขายแล้ว'
                                                        : 'ปิดใช้งาน'}
                                                </span>
                                              </td>
                                              <td>{a.order_code || '-'}</td>
                                              <td>
                                                {isEditing ? (
                                                  <div className="row" style={{ gap: 6 }}>
                                                    <button
                                                      type="button"
                                                      className="btn sm"
                                                      onClick={() => saveEditAccount(a.id)}
                                                    >
                                                      บันทึก
                                                    </button>
                                                    <button
                                                      type="button"
                                                      className="btn sm ghost"
                                                      onClick={() => setEditingId(null)}
                                                    >
                                                      ยกเลิก
                                                    </button>
                                                  </div>
                                                ) : editable ? (
                                                  <div className="row" style={{ gap: 6 }}>
                                                    <button
                                                      type="button"
                                                      className="btn sm ghost"
                                                      onClick={() => startEditAccount(a)}
                                                    >
                                                      แก้ไข
                                                    </button>
                                                    <button
                                                      type="button"
                                                      className="btn sm ghost"
                                                      onClick={() => toggleAccount(a.id, a.status)}
                                                    >
                                                      {a.status === 'disabled' ? 'เปิดขาย' : 'ปิดใช้งาน'}
                                                    </button>
                                                    <button
                                                      type="button"
                                                      className="linkbtn"
                                                      style={{ color: 'var(--bad)' }}
                                                      onClick={() => deleteAccount(a.id, a.phone)}
                                                    >
                                                      ลบ
                                                    </button>
                                                  </div>
                                                ) : (
                                                  <span className="muted" style={{ fontSize: '.78rem' }}>
                                                    ขาย/จองแล้ว
                                                  </span>
                                                )}
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : (
                                  <p className="muted" style={{ fontSize: '.88rem' }}>
                                    {accounts.length
                                      ? 'ไม่มีบัญชีในสถานะที่เลือก'
                                      : 'ยังไม่มีบัญชีในแพ็กเกจนี้ — กด “+ เพิ่มบัญชีในแพ็กเกจนี้” ด้านบนเพื่อเติมสต็อก'}
                                  </p>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'orders' && (
          <>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2>ออเดอร์ทั้งหมด</h2>
              <div className="row">
                <input
                  type="text"
                  className="searchInput"
                  placeholder="ค้นหาเลขออเดอร์ / ชื่อ LINE / เบอร์"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                />
                <select style={{ width: 'auto' }} value={orderFilter} onChange={(e) => setOrderFilter(e.target.value)}>
                  <option value="">ทุกสถานะ</option>
                  <option value="manual_review">รอร้านตรวจสลิป</option>
                  <option value="claim_open">ขอเคลม</option>
                  <option value="delivered">ส่งแล้ว</option>
                  <option value="claim_closed">ปิดเคลมแล้ว</option>
                  <option value="pending_payment">รอชำระเงิน</option>
                  <option value="rejected">สลิปไม่ผ่าน</option>
                  <option value="cancelled">ยกเลิกแล้ว</option>
                </select>
                <a className="btn sm ghost" href="/api/admin/orders/export" download="svip-ellie-orders.csv">
                  Export CSV
                </a>
              </div>
            </div>
            {orders.length ? (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>เลขที่</th>
                      <th>เวลา</th>
                      <th>ลูกค้า</th>
                      <th>แพ็กเกจ</th>
                      <th>บาท</th>
                      <th>สถานะ</th>
                      <th>จัดการ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((o) => (
                      <tr key={o.id}>
                        <td>{o.code}</td>
                        <td>{when(o.created_at)}</td>
                        <td>{o.customer_line}</td>
                        <td>
                          {(() => {
                            try {
                              const arr = o.items_json ? JSON.parse(o.items_json) : null;
                              if (Array.isArray(arr) && (arr.length > 1 || (arr[0]?.qty ?? 1) > 1)) {
                                return arr.map((it: any) => `${appOf(it.appId).short} ${dur(it.days)} ×${it.qty}`).join(', ');
                              }
                            } catch {}
                            return `${appOf(o.app_id).name} ${dur(o.days)}`;
                          })()}
                        </td>
                        <td>
                          {o.price_thb}
                          {o.coupon_code && (
                            <div className="muted" style={{ fontSize: '.74rem' }}>
                              โค้ด {o.coupon_code} (-{o.discount_thb})
                            </div>
                          )}
                        </td>
                        <td>
                          <span className={'pill ' + (o.status === 'delivered' || o.status === 'claim_closed' ? 'ok' : o.status === 'rejected' || o.status === 'cancelled' ? 'bad' : 'warn')}>
                            {ADMIN_ORDER_STATUS[o.status] ?? o.status}
                          </span>
                          {o.review_reason && <div className="muted" style={{ fontSize: '.78rem' }}>{o.review_reason}</div>}
                          {o.claim_reason && (
                            <div className="muted" style={{ fontSize: '.78rem', color: 'var(--warn)' }}>
                              ปัญหาเคลม: {o.claim_reason}
                            </div>
                          )}
                          {o.account_phone && (
                            <div className="muted" style={{ fontSize: '.74rem', whiteSpace: 'normal', maxWidth: 220 }}>
                              บัญชี: {o.account_phone}
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="row">
                            {o.slip_id && (
                              <a className="btn sm ghost" href={`/api/admin/slips/${o.slip_id}/image`} target="_blank" rel="noreferrer">
                                ดูสลิป
                              </a>
                            )}
                            {o.status === 'manual_review' && (
                              <>
                                <button
                                  className="btn sm"
                                  onClick={async () => {
                                    try {
                                      await api.admin.approve(o.id);
                                      toast('อนุมัติและจ่ายบัญชีแล้ว');
                                      await loadAll();
                                      onRefreshPublic();
                                    } catch (e: any) {
                                      toast(e.message);
                                    }
                                  }}
                                >
                                  อนุมัติ
                                </button>
                                <button
                                  className="btn sm ghost"
                                  onClick={async () => {
                                    await api.admin.reject(o.id);
                                    toast('ปฏิเสธออเดอร์แล้ว');
                                    await loadAll();
                                    onRefreshPublic();
                                  }}
                                >
                                  ปฏิเสธ
                                </button>
                              </>
                            )}
                            {o.status === 'claim_open' && (() => {
                              let soldAccs: { id: string; phone: string; packageId: string }[] = [];
                              try {
                                const parsed = o.accounts_json ? JSON.parse(o.accounts_json) : [];
                                if (Array.isArray(parsed)) soldAccs = parsed.filter((x) => x?.id);
                              } catch {}
                              const selectedAccId = claimTarget[o.id] ?? soldAccs[0]?.id;
                              return (
                                <>
                                  {soldAccs.length > 1 && (
                                    <select
                                      aria-label="เลือกบัญชีที่จะส่งทดแทน"
                                      style={{ width: 'auto', padding: '6px 10px', fontSize: '.82rem' }}
                                      value={selectedAccId}
                                      onChange={(e) => setClaimTarget((prev) => ({ ...prev, [o.id]: e.target.value }))}
                                    >
                                      {soldAccs.map((ac) => (
                                        <option key={ac.id} value={ac.id}>
                                          เปลี่ยน: {ac.phone} ({ac.packageId})
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                  <button
                                    className="btn sm"
                                    onClick={async () => {
                                      try {
                                        const res = await api.admin.replaceAccount(o.id, soldAccs.length > 1 ? selectedAccId : undefined);
                                        toast(`ส่งบัญชีใหม่ (${res.newPhone}) ให้ลูกค้าและปิดเคลมแล้ว`);
                                        await loadAll();
                                        onRefreshPublic();
                                      } catch (e: any) {
                                        toast(e.message);
                                      }
                                    }}
                                  >
                                    ส่งบัญชีใหม่ให้เคลม
                                  </button>
                                  <button
                                    className="btn sm ghost"
                                    onClick={async () => {
                                      const note = window.prompt('หมายเหตุปิดเคลมให้ลูกค้าเห็น (เว้นว่างได้):', 'ตรวจสอบและแก้ไขให้เรียบร้อยแล้ว');
                                      if (note === null) return;
                                      await api.admin.closeClaim(o.id, note.trim() || undefined);
                                      toast('ปิดเคลมแล้ว');
                                      await loadAll();
                                    }}
                                  >
                                    ปิดเคลม
                                  </button>
                                </>
                              );
                            })()}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="lead">ยังไม่มีออเดอร์</p>
            )}
          </>
        )}

        {tab === 'coupons' && (
          <>
            <h2>โค้ดส่วนลด (Coupons)</h2>
            <p className="lead">สร้างโค้ดส่วนลดแบบลดเป็นบาทหรือเปอร์เซ็นต์ ระบบตรวจสิทธิ์และคำนวณส่วนลดฝั่งเซิร์ฟเวอร์</p>
            <form
              className="formgrid"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api.admin.createCoupon({
                    code: cCode,
                    type: cType,
                    value: Number(cValue),
                    minOrder: Number(cMin) || 0,
                    maxUses: Number(cMax) || 50,
                    expiresDays: Number(cExpDays) || 0,
                  });
                  setCCode('');
                  toast('สร้างโค้ดส่วนลดเรียบร้อยแล้ว');
                  await loadAll();
                } catch (err: any) {
                  toast(err.message);
                }
              }}
            >
              <label className="field">
                รหัสโค้ด (A-Z, 0-9)
                <input
                  type="text"
                  required
                  maxLength={24}
                  placeholder="เช่น ELLIE10"
                  value={cCode}
                  onChange={(e) => setCCode(e.target.value.toUpperCase())}
                />
              </label>
              <label className="field">
                ประเภทส่วนลด
                <select value={cType} onChange={(e) => setCType(e.target.value as 'fixed' | 'percent')}>
                  <option value="fixed">ลดเป็นบาท (฿)</option>
                  <option value="percent">ลดเป็นเปอร์เซ็นต์ (%)</option>
                </select>
              </label>
              <label className="field">
                มูลค่าส่วนลด ({cType === 'percent' ? '%' : 'บาท'})
                <input type="number" min={1} max={cType === 'percent' ? 95 : 10000} required value={cValue} onChange={(e) => setCValue(e.target.value)} />
              </label>
              <label className="field">
                ยอดขั้นต่ำ (บาท)
                <input type="number" min={0} value={cMin} onChange={(e) => setCMin(e.target.value)} />
              </label>
              <label className="field">
                จำกัดจำนวนสิทธิ์ (ครั้ง)
                <input type="number" min={1} value={cMax} onChange={(e) => setCMax(e.target.value)} />
              </label>
              <label className="field">
                หมดอายุใน (วัน, 0 = ไม่หมดอายุ)
                <input type="number" min={0} value={cExpDays} onChange={(e) => setCExpDays(e.target.value)} />
              </label>
              <button className="btn">สร้างโค้ดส่วนลด</button>
            </form>

            {coupons.length ? (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>โค้ด</th>
                      <th>ส่วนลด</th>
                      <th>ขั้นต่ำ</th>
                      <th>ใช้แล้ว</th>
                      <th>สถานะ</th>
                      <th>จัดการ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {coupons.map((c) => (
                      <tr key={c.code}>
                        <td>
                          <b>{c.code}</b>
                        </td>
                        <td>{c.type === 'percent' ? `${c.value}%` : `${c.value} ฿`}</td>
                        <td>{c.min_order > 0 ? `${c.min_order} ฿` : '-'}</td>
                        <td>
                          {c.used_count} / {c.max_uses}
                        </td>
                        <td>
                          <span className={'pill ' + (c.is_active ? 'ok' : 'warn')}>
                            {c.is_active ? 'เปิดใช้งาน' : 'ปิดอยู่'}
                          </span>
                        </td>
                        <td>
                          <div className="row">
                            <button
                              className="btn sm ghost"
                              onClick={async () => {
                                await api.admin.toggleCoupon(c.code, !c.is_active);
                                await loadAll();
                              }}
                            >
                              {c.is_active ? 'ปิดโค้ด' : 'เปิดโค้ด'}
                            </button>
                            <button
                              className="linkbtn"
                              style={{ color: 'var(--bad)' }}
                              onClick={async () => {
                                await api.admin.deleteCoupon(c.code);
                                toast('ลบโค้ดส่วนลดแล้ว');
                                await loadAll();
                              }}
                            >
                              ลบ
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="lead">ยังไม่มีโค้ดส่วนลด</p>
            )}
          </>
        )}

        {tab === 'reviews' && (
          <>
            <h2>รีวิวจากลูกค้าผู้ซื้อจริง</h2>
            <p className="lead">ลูกค้า 1 ออเดอร์ที่ชำระเงินแล้วสามารถส่งรีวิวได้ 1 ครั้ง สามารถซ่อนหรือลบรีวิวที่ไม่เหมาะสมได้</p>
            {reviews.length ? (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>ออเดอร์</th>
                      <th>ลูกค้า</th>
                      <th>คะแนน</th>
                      <th>ข้อความ</th>
                      <th>สถานะ</th>
                      <th>จัดการ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reviews.map((r) => (
                      <tr key={r.id}>
                        <td>{r.order_code || '-'}</td>
                        <td>
                          {r.customer_name}
                          <div className="muted" style={{ fontSize: '.76rem' }}>
                            {r.package_label}
                          </div>
                        </td>
                        <td style={{ color: '#d97706', whiteSpace: 'nowrap' }}>{'★'.repeat(r.rating)}</td>
                        <td style={{ maxWidth: 280 }}>{r.comment}</td>
                        <td>
                          <span className={'pill ' + (r.is_visible ? 'ok' : 'warn')}>
                            {r.is_visible ? 'แสดงหน้าร้าน' : 'ซ่อนอยู่'}
                          </span>
                        </td>
                        <td>
                          <div className="row">
                            <button
                              className="btn sm ghost"
                              onClick={async () => {
                                await api.admin.toggleReview(r.id, !r.is_visible);
                                await loadAll();
                                onRefreshPublic();
                              }}
                            >
                              {r.is_visible ? 'ซ่อน' : 'แสดง'}
                            </button>
                            <button
                              className="linkbtn"
                              style={{ color: 'var(--bad)' }}
                              onClick={async () => {
                                await api.admin.deleteReview(r.id);
                                toast('ลบรีวิวแล้ว');
                                await loadAll();
                                onRefreshPublic();
                              }}
                            >
                              ลบ
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="lead">ยังไม่มีรีวิวจากลูกค้า</p>
            )}
          </>
        )}

        {tab === 'price' && (
          <>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <h2>จัดการราคาและเปิด/ปิดแพ็กเกจ</h2>
                <p className="lead">ราคาใหม่และสถานะการแสดงผลจะมีผลที่หน้าร้านทันที หากต้องการเพิ่มแอปหรือระยะเวลาใหม่ กดจัดการรายแอปได้เลย</p>
              </div>
              <button type="button" className="btn sm" onClick={() => setTab('apps')}>
                + เพิ่มแอป / แพ็กเกจใหม่
              </button>
            </div>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>แพ็กเกจ</th>
                    <th>ราคา (บาท)</th>
                    <th>สถานะหน้าร้าน</th>
                    <th>จัดการ</th>
                  </tr>
                </thead>
                <tbody>
                  {stock.map((x) => (
                    <tr key={x.id}>
                      <td>
                        {appOf(x.appId).name} {dur(x.days)}
                      </td>
                      <td>
                        <input
                          type="number"
                          min={1}
                          defaultValue={x.price}
                          aria-label={`ราคา ${appOf(x.appId).name} ${dur(x.days)}`}
                          onBlur={(e) => savePrice(x.id, e.target.value, x.price)}
                        />
                      </td>
                      <td>
                        <span className={'pill ' + (x.active ? 'ok' : 'warn')}>
                          {x.active ? 'เปิดขาย' : 'ซ่อนอยู่'}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn sm ghost"
                          onClick={async () => {
                            try {
                              await api.admin.setPrice(x.id, x.price, !x.active);
                              toast(x.active ? 'ซ่อนแพ็กเกจจากหน้าร้านแล้ว' : 'เปิดขายแพ็กเกจบนหน้าร้านแล้ว');
                              await loadAll();
                              onRefreshPublic();
                            } catch (err: any) {
                              toast(err.message);
                            }
                          }}
                        >
                          {x.active ? 'ซ่อนชั่วคราว' : 'เปิดขาย'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'audit' && (
          <>
            <h2>ประวัติการทำงานแอดมิน (Audit Log)</h2>
            <p className="lead">บันทึกการแก้ไขสต็อก อนุมัติสลิป เคลม คูปอง และตั้งค่าร้านย้อนหลังล่าสุด 120 รายการ</p>
            {auditLogs.length ? (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>เวลา</th>
                      <th>ผู้ดูแล</th>
                      <th>รายการ</th>
                      <th>เป้าหมาย</th>
                      <th>รายละเอียด</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((a) => (
                      <tr key={a.id}>
                        <td>{when(a.created_at)}</td>
                        <td>{a.admin_email}</td>
                        <td>
                          <span className="pill ok">{a.action}</span>
                        </td>
                        <td>{a.target || '-'}</td>
                        <td style={{ whiteSpace: 'normal', minWidth: 160 }}>{a.detail || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="lead">ยังไม่มีประวัติการทำงาน</p>
            )}
          </>
        )}

        {tab === 'reject' && (
          <>
            <h2>สลิปที่ไม่ผ่าน</h2>
            {rejects.length ? (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>เวลา</th>
                      <th>ออเดอร์</th>
                      <th>ลูกค้า</th>
                      <th>ยอด</th>
                      <th>เหตุผล</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rejects.map((r) => (
                      <tr key={r.id}>
                        <td>{when(r.created_at)}</td>
                        <td>{r.code}</td>
                        <td>{r.customer_line}</td>
                        <td>{r.price_thb}</td>
                        <td>
                          <span className="pill bad">{r.reason}</span>
                        </td>
                        <td>
                          {r.has_image && (
                            <a className="linkbtn" href={`/api/admin/slips/${r.id}/image`} target="_blank" rel="noreferrer">
                              ดูสลิป
                            </a>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="lead">ยังไม่มีสลิปที่ไม่ผ่าน</p>
            )}
          </>
        )}

        {tab === 'settings' && cfg && (
          <SettingsForm
            cfg={cfg}
            apps={appList}
            onSaved={async () => {
              await loadAll();
              onRefreshPublic();
            }}
          />
        )}

        {tab === 'manual' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div>
              <h2>คู่มือตั้งค่าและดูแลร้าน (สำหรับเจ้าของร้าน)</h2>
              <p className="lead" style={{ fontSize: '.9rem' }}>
                ทำตาม 5 ขั้นตอนด้านล่างเพื่อเปิดร้านรับเงินและส่งรหัสอัตโนมัติ 24 ชั่วโมงได้ครบสมบูรณ์
              </p>
            </div>

            <div className="inlineForm">
              <b>1. วิธีเชื่อมตรวจสลิปอัตโนมัติฟรี (SlipOK ฟรี 100 สลิป/เดือน)</b>
              <ol className="rules" style={{ marginTop: 10 }}>
                <li>
                  แอด LINE Official <b>@slipok</b> กดเมนูสมัครสมาชิก แล้วเลือกแพ็กเกจ <b>Free (ฟรี 100 สลิป/เดือน ไม่มีค่าใช้จ่าย)</b>
                </li>
                <li>
                  ในหน้าจัดการสาขาของ SlipOK ให้กด <b>เพิ่มบัญชีธนาคาร / พร้อมเพย์รับเงินของร้าน</b> ให้ตรงกับบัญชีที่ใช้รับโอนจริง
                </li>
                <li>
                  คัดลอก <b>API URL</b> (เช่น <code>https://api.slipok.com/api/line/apikey/12345</code>) และ <b>API Key</b>
                </li>
                <li>
                  กลับมาที่แท็บ <b>ตั้งค่าร้าน</b> → หัวข้อ <b>ระบบตรวจสลิปอัตโนมัติ</b> วาง API URL และ API Key แล้วกดปุ่ม{' '}
                  <b>บันทึก &amp; ทดสอบเชื่อมต่อ SlipOK</b> หากขึ้นแถบสีเขียวแสดงจำนวนโควต้า แปลว่าพร้อมใช้งานทันที
                </li>
              </ol>
            </div>

            <div className="inlineForm">
              <b>2. วิธีตั้งบัญชีรับเงิน &amp; สร้าง QR ล็อกยอดเงินอัตโนมัติ</b>
              <ol className="rules" style={{ marginTop: 10 }}>
                <li>
                  ไปที่แท็บ <b>ตั้งค่าร้าน</b> → หัวข้อ <b>บัญชีรับเงินและ QR</b> กรอกชื่อธนาคาร ชื่อบัญชี เลขบัญชี
                </li>
                <li>
                  แนะนำให้กรอกช่อง <b>พร้อมเพย์</b> (เบอร์มือถือ 10 หลัก หรือเลขบัตรประชาชน 13 หลัก) ด้วย ระบบจะสร้าง{' '}
                  <b>QR พร้อมเพย์ที่ล็อกยอดเงินตรงตามออเดอร์</b> ให้ลูกค้าสแกนจ่ายอัตโนมัติทุกออเดอร์ ไม่ต้องกลัวลูกค้าโอนผิดยอด
                </li>
              </ol>
            </div>

            <div className="inlineForm">
              <b>3. วิธีเติมบัญชี ดูรหัส แก้ไข และลบบัญชีในสต็อก</b>
              <ol className="rules" style={{ marginTop: 10 }}>
                <li>
                  ไปที่แท็บ <b>สต็อกบัญชี</b> จะเห็นรายการแพ็กเกจแยกตามแอปและจำนวนวัน
                </li>
                <li>
                  กดปุ่ม <b>+ เพิ่มบัญชี</b> หลังแพ็กเกจที่ต้องการ เติมได้ทั้งทีละบัญชี หรือกดสลับเป็น <b>เพิ่มหลายบัญชีพร้อมกัน</b> (วางบรรทัดละ 1 บัญชี รูปแบบ <code>เบอร์โทร,รหัสผ่าน</code>) ระบบกันเบอร์ซ้ำให้อัตโนมัติ
                </li>
                <li>
                  กดปุ่ม <b>ดูบัญชีทั้งหมด</b> เพื่อกด <b>ดูรหัส</b>, <b>แก้ไข</b> เบอร์/รหัสผ่าน, <b>ปิดใช้งานชั่วคราว</b> หรือ <b>ลบ</b> บัญชีได้ตลอดเวลา
                </li>
              </ol>
            </div>

            <div className="inlineForm">
              <b>4. วิธีเปลี่ยนรูปไอคอนแอป &amp; โลโก้ร้าน</b>
              <ol className="rules" style={{ marginTop: 10 }}>
                <li>
                  ไปที่แท็บ <b>ตั้งค่าร้าน</b> → หัวข้อบนสุด <b>รูปมาสคอต / โลโก้ร้าน และรูปประจำแอป</b>
                </li>
                <li>
                  กดอัปโหลดรูปแยกตามช่อง (โลโก้หลัก, Meitu SVIP, Xingtu VIP, Xingtu SVIP) รูปจะไปแสดงบนหน้าแรกและหน้าเลือกซื้อสินค้าทันที
                </li>
              </ol>
            </div>

            <div className="inlineForm">
              <b>5. วิธีจัดการเคลม 1 คลิก, โค้ดส่วนลด, ปิดร้านชั่วคราว และแจ้งเตือน</b>
              <ol className="rules" style={{ marginTop: 10 }}>
                <li>
                  <b>เมื่อลูกค้าแจ้งเคลม (ภายใน 20 นาที):</b> ไปที่แท็บ <b>ออเดอร์</b> จะเห็นสาเหตุที่ลูกค้าแจ้ง กดปุ่ม <b>ส่งบัญชีใหม่ให้เคลม</b> ระบบจะดึงบัญชีว่างส่งทดแทนให้ลูกค้าดูในลิงก์เดิมและปิดเคลมให้ในคลิกเดียว
                </li>
                <li>
                  <b>สร้างโปรโมชัน:</b> ไปที่แท็บ <b>คูปอง</b> ตั้งรหัสโค้ด ลดเป็นบาทหรือ % กำหนดยอดขั้นต่ำและจำนวนสิทธิ์ได้
                </li>
                <li>
                  <b>ประกาศหน้าร้าน / พักร้าน:</b> ตั้งแถบข้อความโปรโมชันด้านบนสุดของเว็บ หรือติ๊กปิดรับออเดอร์ชั่วคราวได้ที่แท็บ <b>ตั้งค่าร้าน</b>
                </li>
                <li>
                  <b>รับแจ้งเตือนเข้ามือถือ:</b> ใส่ Discord Webhook URL หรือ Telegram Bot Token + Chat ID ในแท็บ <b>ตั้งค่าร้าน</b> แล้วกดปุ่ม <b>ทดสอบส่งแจ้งเตือน</b> เพื่อให้เด้งเตือนทุกครั้งที่ขายได้ สต็อกใกล้หมด หรือมีเคลม
                </li>
              </ol>
            </div>

            <div className="row">
              <button type="button" className="btn sm" onClick={() => setTab('settings')}>
                ไปหน้าตั้งค่าร้านทันที
              </button>
              <button type="button" className="btn sm ghost" onClick={() => setTab('stock')}>
                ไปหน้าเติมสต็อกบัญชี
              </button>
            </div>
          </div>
        )}
      </section>
    </>
  );
}

const MEDIA_ITEMS: { slot: MediaSlot; title: string; hint: string }[] = [
  {
    slot: 'mascot',
    title: 'รูปโลโก้ร้าน / มาสคอตหลัก',
    hint: 'แสดงที่โลโก้มุมซ้ายบน, ตะกร้าสินค้า, หน้าสั่งซื้อ และตู้เซฟรับรหัส',
  },
  {
    slot: 'meitu',
    title: 'รูปไอคอนแอป Meitu SVIP',
    hint: 'แสดงแทนกล่อง MT SVIP PASS บนหน้าแรก และหัวหมวด Meitu ในหน้าเลือกซื้อสินค้า',
  },
  {
    slot: 'xvip',
    title: 'รูปไอคอนแอป 醒图 Xingtu VIP',
    hint: 'แสดงแทนกล่อง 醒图 VIP PASS บนหน้าแรก และหัวหมวด Xingtu VIP ในหน้าเลือกซื้อสินค้า',
  },
  {
    slot: 'xsvip',
    title: 'รูปไอคอนแอป 醒图 Xingtu SVIP',
    hint: 'แสดงแทนกล่อง 醒图 SVIP บนหน้าแรก และหัวหมวด Xingtu SVIP ในหน้าเลือกซื้อสินค้า',
  },
];

function SettingsForm({ cfg, apps, onSaved }: { cfg: any; apps: AdminAppSummary[]; onSaved: () => Promise<void> }) {
  const [store, setStore] = useState(
    cfg.store ?? { announcement: '', isOpen: true, closedMessage: 'ร้านปิดปรับปรุงระบบชั่วคราว จะกลับมาเปิดเร็วๆ นี้ค่ะ' },
  );
  const [pay, setPay] = useState(cfg.payment);
  const [contact, setContact] = useState(cfg.contact);
  const [slipProvider, setSlipProvider] = useState<string>(cfg.slipApi?.provider || 'auto');
  const [branchId, setBranchId] = useState<string>(cfg.slipApi?.branchId || '');
  const [slipApiKey, setSlipApiKey] = useState('');
  const [slipQuota, setSlipQuota] = useState<{ branchId: string; quota: number; overQuota: number } | null>(null);
  const [testingSlip, setTestingSlip] = useState(false);
  const [discordWebhook, setDiscordWebhook] = useState('');
  const [tgToken, setTgToken] = useState('');
  const [tgChatId, setTgChatId] = useState<string>(cfg.notify?.telegramChatId || '');
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [uploading, setUploading] = useState<string | null>(null);
  const mediaKeys: Record<MediaSlot, string> = cfg.media ?? { mascot: '', meitu: '', xvip: '', xsvip: '' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 18, borderBottom: '1px solid var(--line)' }}
        onSubmit={async (e) => {
          e.preventDefault();
          await api.admin.saveSettings('store', store);
          toast('บันทึกสถานะร้านและแถบประกาศแล้ว');
          await onSaved();
        }}
      >
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>สถานะร้าน & แถบประกาศหน้าร้าน</h2>
          <span className={'pill ' + (store.isOpen ? 'ok' : 'bad')}>
            {store.isOpen ? 'เปิดรับออเดอร์ปกติ' : 'ปิดรับออเดอร์ชั่วคราว'}
          </span>
        </div>
        <label className="field">
          แถบประกาศบนสุดของเว็บ (เว้นว่างเพื่อซ่อน)
          <input
            type="text"
            maxLength={180}
            placeholder="เช่น โปรเปิดร้านใหม่! ใส่โค้ด ELLIE10 ลดทันที 10 บาท"
            value={store.announcement}
            onChange={(e) => setStore({ ...store, announcement: e.target.value })}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={store.isOpen}
            onChange={(e) => setStore({ ...store, isOpen: e.target.checked })}
          />
          <span>เปิดรับออเดอร์อัตโนมัติ (ติ๊กออกเพื่อพักร้านชั่วคราว ลูกค้าจะกดสั่งซื้อไม่ได้)</span>
        </label>
        {!store.isOpen && (
          <label className="field">
            ข้อความแจ้งเตือนตอนปิดร้าน
            <input
              type="text"
              maxLength={200}
              value={store.closedMessage}
              onChange={(e) => setStore({ ...store, closedMessage: e.target.value })}
            />
          </label>
        )}
        <div className="row">
          <button className="btn sm">บันทึกสถานะร้าน</button>
        </div>
      </form>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <h2>รูปมาสคอต / โลโก้ร้าน และรูปประจำแอป</h2>
          <p className="lead" style={{ fontSize: '.9rem' }}>
            อัปโหลดรูปของคุณมาแทนที่รูปหมีได้ทุกจุด (รองรับ JPG, PNG, WEBP ไม่เกิน 5 MB แนะนำพื้นหลังใส PNG)
          </p>
        </div>
        <div className="mediaGrid">
          {MEDIA_ITEMS.map(({ slot, title, hint }) => {
            const key = mediaKeys[slot];
            const previewUrl = key ? `/api/media/${slot}?v=${encodeURIComponent(key.slice(-16))}` : '';
            const isBusy = uploading === slot;
            return (
              <div className="mediaCard" key={slot}>
                <div className="mediaThumb">
                  {previewUrl ? (
                    <img src={previewUrl} alt={title} />
                  ) : slot === 'meitu' || slot === 'xvip' || slot === 'xsvip' ? (
                    <AppIcon app={slot} alt={title} />
                  ) : (
                    <div style={{ width: 58 }}>
                      <Bear t={0} />
                    </div>
                  )}
                </div>
                <div className="mediaBody">
                  <b>{title}</b>
                  <small className="muted">{hint}</small>
                  <div className="row" style={{ marginTop: 6 }}>
                    <label className="btn sm ghost mediaUploadBtn">
                      {isBusy ? 'กำลังอัปโหลด...' : previewUrl ? 'เปลี่ยนรูป' : 'อัปโหลดรูป'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={isBusy}
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (!f) return;
                          setUploading(slot);
                          try {
                            await api.admin.uploadMedia(slot, f);
                            toast(`อัปโหลด${title}แล้ว`);
                            await onSaved();
                          } catch (err: any) {
                            toast(err.message || 'อัปโหลดไม่สำเร็จ');
                          } finally {
                            setUploading(null);
                          }
                        }}
                      />
                    </label>
                    {previewUrl && (
                      <button
                        type="button"
                        className="linkbtn"
                        disabled={isBusy}
                        onClick={async () => {
                          setUploading(slot);
                          try {
                            await api.admin.deleteMedia(slot);
                            toast('ลบรูปและกลับไปใช้รูปเริ่มต้นแล้ว');
                            await onSaved();
                          } catch (err: any) {
                            toast(err.message);
                          } finally {
                            setUploading(null);
                          }
                        }}
                      >
                        ลบรูป
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        onSubmit={async (e) => {
          e.preventDefault();
          await api.admin.saveSettings('payment', pay);
          toast('บันทึกบัญชีรับเงินแล้ว');
          await onSaved();
        }}
      >
        <h2>บัญชีรับเงินและ QR</h2>
        <div className="formgrid">
          <label className="field">
            ธนาคาร
            <input type="text" value={pay.bankName} onChange={(e) => setPay({ ...pay, bankName: e.target.value })} />
          </label>
          <label className="field">
            ชื่อบัญชี
            <input type="text" value={pay.accountName} onChange={(e) => setPay({ ...pay, accountName: e.target.value })} />
          </label>
          <label className="field">
            เลขบัญชี
            <input type="text" value={pay.accountNumber} onChange={(e) => setPay({ ...pay, accountNumber: e.target.value })} />
          </label>
          <label className="field">
            พร้อมเพย์ (ถ้ามี)
            <input type="text" value={pay.promptPay} onChange={(e) => setPay({ ...pay, promptPay: e.target.value })} />
          </label>
        </div>
        <div className="row">
          <button className="btn sm">บันทึกบัญชีรับเงิน</button>
        </div>
      </form>

      <label className="field">
        อัปโหลดรูป QR รับเงิน (JPG, PNG, WEBP)
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              await api.admin.uploadQr(f);
              toast('อัปโหลด QR แล้ว');
              await onSaved();
            } catch (err: any) {
              toast(err.message);
            }
          }}
        />
      </label>

      <AdminDeliveryFieldsForm apps={apps} deliveryFields={cfg.deliveryFields ?? {}} onSaved={onSaved} />

      <AdminGuideForm guide={cfg.guide} onSaved={onSaved} />

      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        onSubmit={async (e) => {
          e.preventDefault();
          await api.admin.saveSettings('contact', contact);
          toast('บันทึกช่องทางติดต่อแล้ว');
          await onSaved();
        }}
      >
        <h2>ช่องทางติดต่อร้าน</h2>
        <div className="formgrid">
          <label className="field">
            LINE
            <input type="text" value={contact.line} onChange={(e) => setContact({ ...contact, line: e.target.value })} />
          </label>
          <label className="field">
            X
            <input type="text" value={contact.x} onChange={(e) => setContact({ ...contact, x: e.target.value })} />
          </label>
          <label className="field">
            Facebook
            <input type="text" value={contact.fb} onChange={(e) => setContact({ ...contact, fb: e.target.value })} />
          </label>
        </div>
        <div className="row">
          <button className="btn sm">บันทึกช่องทางติดต่อ</button>
        </div>
      </form>

      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 14, borderTop: '1px solid var(--line)' }}
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const updated = await api.admin.saveSettings('slipApi', {
              provider: slipProvider,
              branchId,
              apiKey: slipApiKey,
            });
            if (updated?.slipApi?.branchId) setBranchId(updated.slipApi.branchId);
            setSlipApiKey('');
            if (slipProvider === 'slipok' && (slipApiKey.trim() || cfg.slipApi?.hasApiKey)) {
              setTestingSlip(true);
              try {
                const q = await api.admin.slipOkQuota();
                setSlipQuota(q);
                toast(`บันทึกและเชื่อม SlipOK สำเร็จ! โควต้าคงเหลือ ${q.quota} สลิป`);
              } catch (qErr: any) {
                setSlipQuota(null);
                toast('บันทึกแล้ว แต่ทดสอบ SlipOK ไม่ผ่าน: ' + (qErr.message || 'ตรวจคีย์อีกครั้ง'));
              } finally {
                setTestingSlip(false);
              }
            } else {
              toast('บันทึกการตั้งค่าตรวจสลิปแล้ว');
            }
            await onSaved();
          } catch (err: any) {
            toast(err.message);
          }
        }}
      >
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>ระบบตรวจสลิปอัตโนมัติ (รองรับ SlipOK ฟรี)</h2>
          <span className={'pill ' + (cfg.slipApi?.hasApiKey ? 'ok' : 'warn')}>
            {cfg.slipApi?.hasApiKey ? 'เชื่อม API Key แล้ว (เข้ารหัส)' : 'รอใส่ API Key'}
          </span>
        </div>

        {(slipProvider === 'slipok' || (slipProvider === 'auto' && !cfg.slipApi?.hasApiKey)) && (
          <div className="inlineForm" style={{ fontSize: '.86rem', lineHeight: 1.65 }}>
            <b>วิธีสมัครและเอาคีย์ SlipOK แบบฟรี (100 สลิป/เดือน ฟรีไม่มีค่าใช้จ่าย):</b>
            <ol style={{ margin: '6px 0 0', paddingLeft: 20 }}>
              <li>
                แอด LINE Official <b>@slipok</b> แล้วกดเมนูสมัครใช้งานแพ็กเกจ <b>ฟรี (Free 100 สลิป/เดือน)</b>
              </li>
              <li>ผูกเลขบัญชีธนาคารหรือพร้อมเพย์รับเงินของร้านในหน้าตั้งค่าสาขาของ SlipOK</li>
              <li>
                เลือกโหมด <b>SlipOK API</b> ด้านล่าง แล้ววาง <b>API URL</b> (เช่น <code>https://api.slipok.com/api/line/apikey/12345</code> หรือเฉพาะเลขท้าย) คู่กับ{' '}
                <b>API Key</b> แล้วกด <b>บันทึก &amp; ทดสอบเชื่อมต่อ</b> ได้เลย
              </li>
            </ol>
          </div>
        )}

        {slipQuota && slipProvider === 'slipok' && (
          <p className="msg ok" role="status">
            ✓ เชื่อมต่อ SlipOK (Branch <b>{slipQuota.branchId}</b>) สำเร็จ • โควต้าตรวจสลิปคงเหลือ <b>{slipQuota.quota}</b> สลิป
          </p>
        )}

        <div className="formgrid">
          <label className="field">
            โหมดการตรวจสลิป
            <select value={slipProvider} onChange={(e) => setSlipProvider(e.target.value)}>
              <option value="slipok">SlipOK API (แนะนำ — มีแพ็กเกจฟรี 100 สลิป/เดือน)</option>
              <option value="easyslip">EasySlip API (ตรวจอัตโนมัติ)</option>
              <option value="thunder">Thunder Solution API (ตรวจอัตโนมัติ)</option>
              <option value="manual">ร้านตรวจสลิปเองในหลังบ้าน (ไม่ต้องใช้ API)</option>
              <option value="auto">อัตโนมัติ (ตรวจเองเมื่อยังไม่มีคีย์)</option>
            </select>
          </label>
          {slipProvider === 'slipok' && (
            <label className="field">
              SlipOK Branch ID หรือวาง API URL เต็มได้เลย
              <input
                type="text"
                placeholder="เช่น 12345 หรือ https://api.slipok.com/api/line/apikey/12345"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                required={slipProvider === 'slipok'}
              />
            </label>
          )}
          {['easyslip', 'slipok', 'thunder'].includes(slipProvider) && (
            <label className="field">
              API Key {cfg.slipApi?.hasApiKey ? '(เว้นว่างได้หากใช้คีย์เดิม)' : ''}
              <input
                type="password"
                autoComplete="off"
                placeholder={cfg.slipApi?.hasApiKey ? '••••••••••••' : 'วาง API Key จาก SlipOK ที่นี่'}
                value={slipApiKey}
                onChange={(e) => setSlipApiKey(e.target.value)}
                required={!cfg.slipApi?.hasApiKey}
              />
            </label>
          )}
        </div>
        <div className="row">
          <button className="btn sm" disabled={testingSlip}>
            {testingSlip ? 'กำลังทดสอบ SlipOK...' : slipProvider === 'slipok' ? 'บันทึก & ทดสอบเชื่อมต่อ SlipOK' : 'บันทึกโหมดตรวจสลิป'}
          </button>
          {slipProvider === 'slipok' && cfg.slipApi?.hasApiKey && (
            <button
              type="button"
              className="btn sm ghost"
              disabled={testingSlip}
              onClick={async () => {
                setTestingSlip(true);
                try {
                  const q = await api.admin.slipOkQuota();
                  setSlipQuota(q);
                  toast(`เชื่อมต่อสำเร็จ! โควต้าคงเหลือ ${q.quota} สลิป`);
                } catch (err: any) {
                  setSlipQuota(null);
                  toast(err.message || 'เช็กโควต้าไม่สำเร็จ');
                } finally {
                  setTestingSlip(false);
                }
              }}
            >
              เช็กโควต้าคงเหลือ
            </button>
          )}
          {cfg.slipApi?.hasApiKey && (
            <button
              type="button"
              className="btn sm ghost"
              onClick={async () => {
                await api.admin.saveSettings('slipApi', { provider: slipProvider, branchId, clearApiKey: true });
                setSlipQuota(null);
                toast('ล้าง API Key แล้ว');
                await onSaved();
              }}
            >
              ล้าง API Key
            </button>
          )}
        </div>
      </form>

      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 14, borderTop: '1px solid var(--line)' }}
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api.admin.saveSettings('notify', {
              discordWebhook,
              telegramBotToken: tgToken,
              telegramChatId: tgChatId,
            });
            setDiscordWebhook('');
            setTgToken('');
            toast('บันทึกการแจ้งเตือนร้านแล้ว');
            await onSaved();
          } catch (err: any) {
            toast(err.message);
          }
        }}
      >
        <h2>แจ้งเตือนเจ้าของร้านอัตโนมัติ (ทางเลือก)</h2>
        <p className="lead" style={{ fontSize: '.88rem' }}>
          แจ้งเตือนทันทีเมื่อมีออเดอร์ใหม่ สลิปรอตรวจ หรือลูกค้ากดขอเคลม
        </p>
        <div className="formgrid">
          <label className="field">
            Discord Webhook URL {cfg.notify?.hasDiscord ? '(ตั้งค่าไว้แล้ว ✓)' : ''}
            <input
              type="password"
              autoComplete="off"
              placeholder={cfg.notify?.hasDiscord ? '••••••••••••' : 'https://discord.com/api/webhooks/...'}
              value={discordWebhook}
              onChange={(e) => setDiscordWebhook(e.target.value)}
            />
          </label>
          <label className="field">
            Telegram Bot Token {cfg.notify?.hasTelegram ? '(ตั้งค่าไว้แล้ว ✓)' : ''}
            <input
              type="password"
              autoComplete="off"
              placeholder={cfg.notify?.hasTelegram ? '••••••••••••' : '123456:ABC-DEF...'}
              value={tgToken}
              onChange={(e) => setTgToken(e.target.value)}
            />
          </label>
          <label className="field">
            Telegram Chat ID
            <input type="text" placeholder="เช่น -100123456789" value={tgChatId} onChange={(e) => setTgChatId(e.target.value)} />
          </label>
        </div>
        <div className="row">
          <button className="btn sm">บันทึกการแจ้งเตือน</button>
          {(cfg.notify?.hasDiscord || cfg.notify?.hasTelegram) && (
            <button
              type="button"
              className="btn sm ghost"
              onClick={async () => {
                try {
                  const res = await api.admin.testNotify();
                  toast(`ส่งข้อความทดสอบไปยัง ${res.sent.join(' + ')} สำเร็จแล้ว`);
                } catch (err: any) {
                  toast(err.message || 'ส่งทดสอบไม่สำเร็จ');
                }
              }}
            >
              ทดสอบส่งแจ้งเตือน
            </button>
          )}
        </div>
      </form>

      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 14, borderTop: '1px solid var(--line)' }}
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api.admin.changePassword(curPw, newPw);
            setCurPw('');
            setNewPw('');
            toast('เปลี่ยนรหัสผ่านแอดมินเรียบร้อยแล้ว');
          } catch (err: any) {
            toast(err.message);
          }
        }}
      >
        <h2>เปลี่ยนรหัสผ่านแอดมิน</h2>
        <div className="formgrid">
          <label className="field">
            รหัสผ่านปัจจุบัน
            <input type="password" required autoComplete="current-password" value={curPw} onChange={(e) => setCurPw(e.target.value)} />
          </label>
          <label className="field">
            รหัสผ่านใหม่ (อย่างน้อย 10 ตัวอักษร)
            <input type="password" required minLength={10} autoComplete="new-password" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
          </label>
          <button className="btn sm">เปลี่ยนรหัสผ่าน</button>
        </div>
      </form>
    </div>
  );
}
