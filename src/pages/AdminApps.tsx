import { Fragment, useEffect, useState } from 'react';
import type { AppDeliveryFields, CardTone } from '../../shared/catalog';
import { AppIcon } from '../components/Art';
import { StudioAppEmblem } from '../components/HeroShowcase';
import { NavIcon } from '../components/Icons';
import { api, type AdminAppDetailResponse, type AdminAppSummary } from '../lib/api';
import { setAppsStore } from '../lib/media';
import { navigate, useSearch } from '../lib/router';
import { copy, dur, toast } from '../lib/ui';

const TONE_OPTIONS: { value: CardTone; label: string; dot: string }[] = [
  { value: 'iceRose', label: 'ชมพู Ice Rose', dot: '#f3b6cd' },
  { value: 'icePeriwinkle', label: 'ม่วงฟ้า Periwinkle', dot: '#9eb6fa' },
  { value: 'iceMist', label: 'ฟ้ามิ้นท์ Ice Mist', dot: '#8fd7e8' },
];

const QUICK_DAYS = [1, 3, 5, 7, 14, 30, 90, 365];

export function AdminAppsManager({
  onChanged,
  deliveryFields,
}: {
  onChanged: () => Promise<void> | void;
  deliveryFields: Record<string, AppDeliveryFields>;
}) {
  const search = useSearch();
  const activeEditId = new URLSearchParams(search).get('app') || '';

  const [apps, setApps] = useState<AdminAppSummary[]>([]);
  const [loading, setLoading] = useState(true);

  // ฟอร์มสร้างแอปใหม่
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newShort, setNewShort] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newTier, setNewTier] = useState('SVIP');
  const [newBadge, setNewBadge] = useState('NEW');
  const [newTone, setNewTone] = useState<CardTone>('icePeriwinkle');
  const [newDesc, setNewDesc] = useState('');
  const [newIconFile, setNewIconFile] = useState<File | null>(null);
  const [starterRows, setStarterRows] = useState<{ days: string; price: string }[]>([
    { days: '1', price: '20' },
    { days: '7', price: '50' },
    { days: '30', price: '90' },
  ]);

  const loadList = async () => {
    setLoading(true);
    try {
      const list = await api.admin.apps();
      setApps(list);
      setAppsStore(list);
    } catch (err: any) {
      toast(err.message || 'โหลดรายการแอปไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadList();
  }, []);

  const openEditor = (id: string) => {
    navigate(`/admin?app=${encodeURIComponent(id)}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeEditor = () => {
    navigate('/admin');
    loadList();
  };

  const handleCreateApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    try {
      const initialPackages = starterRows
        .map((r) => ({ days: Math.round(Number(r.days)), price: Math.round(Number(r.price)) }))
        .filter((r) => Number.isFinite(r.days) && r.days > 0 && Number.isFinite(r.price) && r.price > 0);

      const created = await api.admin.createApp({
        id: newSlug.trim() || undefined,
        name: newName.trim(),
        short: newShort.trim() || newName.trim(),
        tier: newTier.trim() || 'VIP',
        badge: newBadge.trim() || 'NEW',
        tone: newTone,
        description: newDesc.trim() || undefined,
        note: newDesc.trim() || undefined,
        initialPackages,
      });

      if (newIconFile) {
        await api.admin.uploadAppIcon(created.app.id, newIconFile);
      }

      toast(`สร้างแอป "${created.app.name}" เรียบร้อยแล้ว`);
      setNewName('');
      setNewShort('');
      setNewSlug('');
      setNewDesc('');
      setNewIconFile(null);
      setShowCreate(false);
      await loadList();
      await onChanged();
      openEditor(created.app.id);
    } catch (err: any) {
      toast(err.message || 'สร้างแอปไม่สำเร็จ');
    } finally {
      setCreating(false);
    }
  };

  const quickToggleActive = async (app: AdminAppSummary) => {
    try {
      await api.admin.updateApp(app.id, { active: !app.active });
      toast(!app.active ? `เปิดแสดง "${app.name}" บนหน้าร้านแล้ว` : `ซ่อน "${app.name}" จากหน้าร้านแล้ว`);
      await loadList();
      await onChanged();
    } catch (err: any) {
      toast(err.message);
    }
  };

  if (activeEditId) {
    return (
      <AppDetailEditor
        appId={activeEditId}
        deliveryFields={deliveryFields}
        onBack={closeEditor}
        onChanged={async () => {
          await loadList();
          await onChanged();
        }}
      />
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div>
          <h2>จัดการแอปทั้งหมดของร้าน ({apps.length} แอป)</h2>
          <p className="lead" style={{ fontSize: '.92rem' }}>
            เพิ่มแอปใหม่ เปลี่ยนรูปไอคอน ปรับแต่งการ์ดหน้าร้าน ตั้งราคาแพ็กเกจ และเติมสต็อกรายแอปได้ครบในที่เดียว
          </p>
        </div>
        <button type="button" className="btn" onClick={() => setShowCreate((v) => !v)}>
          {showCreate ? 'ปิดฟอร์มเพิ่มแอป' : '+ เพิ่มแอปใหม่'}
        </button>
      </div>

      {showCreate && (
        <form className="inlineForm appCreateBox" onSubmit={handleCreateApp}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h3 style={{ fontSize: '1.08rem' }}>เพิ่มแอปใหม่เข้าร้าน</h3>
            <span className="muted" style={{ fontSize: '.82rem' }}>
              สร้างเสร็จแล้วสามารถแก้ไขรายละเอียดทุกจุดต่อได้ทันที
            </span>
          </div>

          <div className="formgrid">
            <label className="field">
              ชื่อแอปเต็ม *
              <input
                type="text"
                required
                maxLength={60}
                placeholder="เช่น Wink SVIP, CapCut Pro, Canva Pro"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </label>
            <label className="field">
              ชื่อย่อ (แสดงบนปุ่มกรอง/ตะกร้า)
              <input
                type="text"
                maxLength={32}
                placeholder="เช่น Wink SVIP (เว้นว่างใช้ชื่อเต็ม)"
                value={newShort}
                onChange={(e) => setNewShort(e.target.value)}
              />
            </label>
            <label className="field">
              รหัสแอปภาษาอังกฤษ (เว้นว่างให้ระบบตั้งอัตโนมัติได้)
              <input
                type="text"
                maxLength={28}
                placeholder="เช่น wink, capcut-pro"
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))}
              />
            </label>
          </div>

          <div className="formgrid">
            <label className="field">
              ป้ายระดับบนไอคอน
              <input
                type="text"
                maxLength={10}
                placeholder="เช่น SVIP, VIP, PRO"
                value={newTier}
                onChange={(e) => setNewTier(e.target.value)}
              />
            </label>
            <label className="field">
              ป้ายมุมบนการ์ดหน้าแรก
              <input
                type="text"
                maxLength={22}
                placeholder="เช่น NEW, BEST SELLER, ALL + AI"
                value={newBadge}
                onChange={(e) => setNewBadge(e.target.value)}
              />
            </label>
            <label className="field">
              โทนสีการ์ดหน้าร้าน
              <select value={newTone} onChange={(e) => setNewTone(e.target.value as CardTone)}>
                {TONE_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="formgrid">
            <label className="field" style={{ gridColumn: '1 / -1' }}>
              คำอธิบายแอปสั้นๆ
              <input
                type="text"
                maxLength={220}
                placeholder="เช่น แอปแต่งวิดีโอและรีทัชผิวใสคมชัดระดับ HD ใช้งานได้ครบทุกฟีเจอร์ VIP"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
              />
            </label>
          </div>

          <div className="starterPkgBox">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <b style={{ fontSize: '.88rem' }}>แพ็กเกจเริ่มต้นของแอปนี้ (เพิ่ม/ลบภายหลังได้ตลอด)</b>
              <button
                type="button"
                className="btn sm ghost"
                onClick={() => setStarterRows((r) => [...r, { days: '', price: '' }])}
              >
                + เพิ่มแถวแพ็กเกจ
              </button>
            </div>
            <div className="starterPkgRows">
              {starterRows.map((row, idx) => (
                <div className="starterPkgRow" key={idx}>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    placeholder="จำนวนวัน (เช่น 30)"
                    value={row.days}
                    onChange={(e) =>
                      setStarterRows((prev) => prev.map((it, i) => (i === idx ? { ...it, days: e.target.value } : it)))
                    }
                  />
                  <span className="muted">วัน • ราคา</span>
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    placeholder="บาท (เช่น 60)"
                    value={row.price}
                    onChange={(e) =>
                      setStarterRows((prev) => prev.map((it, i) => (i === idx ? { ...it, price: e.target.value } : it)))
                    }
                  />
                  <span className="muted">บาท</span>
                  <button
                    type="button"
                    className="linkbtn"
                    style={{ color: 'var(--bad)' }}
                    onClick={() => setStarterRows((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    ลบ
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', paddingTop: 4 }}>
            <label className="btn sm ghost mediaUploadBtn">
              {newIconFile ? `เลือกไอคอนแล้ว: ${newIconFile.name}` : 'เลือกรูปไอคอนแอป (ไม่บังคับ)'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setNewIconFile(e.target.files?.[0] ?? null)}
              />
            </label>
            <div className="row">
              <button type="button" className="btn ghost" onClick={() => setShowCreate(false)}>
                ยกเลิก
              </button>
              <button type="submit" className="btn" disabled={creating}>
                {creating ? 'กำลังสร้างแอป...' : 'บันทึกและเปิดหน้าแก้ไขแอป →'}
              </button>
            </div>
          </div>
        </form>
      )}

      {loading ? (
        <p className="lead">กำลังโหลดรายการแอป...</p>
      ) : (
        <div className="adminAppsGrid">
          {apps.map((app) => (
            <article className={'adminAppCard' + (!app.active ? ' isHidden' : '')} key={app.id}>
              <div className="adminAppTop">
                <div className="adminAppIconWrap">
                  <AppIcon app={app.id} appMeta={app} alt={app.name} />
                </div>
                <div className="adminAppTitleCol">
                  <div className="row" style={{ gap: 6 }}>
                    <h3>{app.name}</h3>
                    <span className={'pill ' + (app.active ? 'ok' : 'warn')}>
                      {app.active ? 'แสดงหน้าร้าน' : 'ซ่อนอยู่'}
                    </span>
                  </div>
                  <small className="muted">
                    รหัส: <code>{app.id}</code> • ป้าย: {app.badge} • ระดับ: {app.tier}
                  </small>
                </div>
              </div>

              <p className="adminAppDesc">{app.description || app.note || 'ยังไม่มีคำอธิบาย'}</p>

              <div className="adminAppMetrics">
                <span>
                  แพ็กเกจเปิดขาย <b>{app.activePackageCount}/{app.packageCount}</b>
                </span>
                <span>
                  พร้อมส่ง <b>{app.availableStock}</b> บัญชี
                </span>
                <span>
                  ขายแล้ว <b>{app.soldCount}</b>
                </span>
              </div>

              <div className="adminAppActions">
                <button type="button" className="btn sm" onClick={() => openEditor(app.id)}>
                  แก้ไขแอป &amp; แพ็กเกจ <NavIcon name="arrow" />
                </button>
                <button type="button" className="btn sm ghost" onClick={() => quickToggleActive(app)}>
                  {app.active ? 'ซ่อนชั่วคราว' : 'เปิดแสดง'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// หน้าแก้ไขของแอปนั้นๆ แบบครบวงจร (ข้อมูลแอป + รูปไอคอน + พรีวิวสด + แพ็กเกจ + สต็อก)
// ============================================================================
function AppDetailEditor({
  appId,
  deliveryFields,
  onBack,
  onChanged,
}: {
  appId: string;
  deliveryFields: Record<string, AppDeliveryFields>;
  onBack: () => void;
  onChanged: () => Promise<void>;
}) {
  const [detail, setDetail] = useState<AdminAppDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingIcon, setUploadingIcon] = useState(false);

  // ฟอร์มแก้ไขข้อมูลแอป
  const [name, setName] = useState('');
  const [short, setShort] = useState('');
  const [tagline, setTagline] = useState('');
  const [badge, setBadge] = useState('');
  const [tier, setTier] = useState('');
  const [tagChip, setTagChip] = useState('');
  const [tone, setTone] = useState<CardTone>('iceRose');
  const [sortOrder, setSortOrder] = useState('1');
  const [description, setDescription] = useState('');
  const [note, setNote] = useState('');
  const [loginGuide, setLoginGuide] = useState('');
  const [active, setActive] = useState(true);

  // ฟอร์มเพิ่มแพ็กเกจใหม่ของแอปนี้
  const [pkgDays, setPkgDays] = useState('');
  const [pkgPrice, setPkgPrice] = useState('');
  const [addingPkg, setAddingPkg] = useState(false);

  // จัดการสต็อกบัญชีของแพ็กเกจในหน้าแก้ไขแอปนี้โดยตรง
  const [openStockPkg, setOpenStockPkg] = useState<string | null>(null);
  const [pkgAccounts, setPkgAccounts] = useState<any[]>([]);
  const [bulkText, setBulkText] = useState('');
  const [singleCountryCode, setSingleCountryCode] = useState('');
  const [singlePhone, setSinglePhone] = useState('');
  const [singlePass, setSinglePass] = useState('');
  const [singleCount, setSingleCount] = useState('1');
  const [useBulk, setUseBulk] = useState(false);
  const [revealedPw, setRevealedPw] = useState<Record<string, string>>({});
  const isXingtuApp = /xvip|xsvip|xingtu|醒图/i.test(`${appId} ${detail?.app.name ?? ''}`);
  const isMeituApp = /meitu/i.test(`${appId} ${detail?.app.name ?? ''}`);
  const stockCountryCodeEnabled = deliveryFields[appId]?.countryCode?.enabled ?? isMeituApp;
  const stockPasswordEnabled = deliveryFields[appId]?.password.enabled ?? !isXingtuApp;

  const loadDetail = async (syncForm = true) => {
    setLoading(true);
    try {
      const res = await api.admin.appDetail(appId);
      setDetail(res);
      if (syncForm) {
        setName(res.app.name);
        setShort(res.app.short);
        setTagline(res.app.tagline);
        setBadge(res.app.badge);
        setTier(res.app.tier);
        setTagChip(res.app.tagChip);
        setTone(res.app.tone);
        setSortOrder(String(res.app.sortOrder));
        setDescription(res.app.description);
        setNote(res.app.note);
        setLoginGuide(res.app.loginGuide);
        setActive(res.app.active);
      }
    } catch (err: any) {
      toast(err.message || 'ไม่พบข้อมูลแอป');
      onBack();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setOpenStockPkg(null);
    setPkgAccounts([]);
    loadDetail(true);
  }, [appId]);

  const handleSaveApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      const updated = await api.admin.updateApp(appId, {
        name: name.trim(),
        short: short.trim() || name.trim(),
        tagline: tagline.trim(),
        badge: badge.trim() || 'POPULAR',
        tier: tier.trim() || 'VIP',
        tagChip: tagChip.trim(),
        tone,
        sortOrder: Number(sortOrder) || 1,
        description: description.trim(),
        note: note.trim(),
        loginGuide: loginGuide.trim(),
        active,
      });
      setDetail(updated);
      toast('บันทึกข้อมูลแอปเรียบร้อยแล้ว');
      await onChanged();
    } catch (err: any) {
      toast(err.message || 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAppActive = async () => {
    const next = !active;
    setActive(next);
    try {
      const updated = await api.admin.updateApp(appId, { active: next });
      setDetail(updated);
      toast(next ? 'เปิดแสดงแอปบนหน้าร้านแล้ว' : 'ซ่อนแอปจากหน้าร้านชั่วคราวแล้ว');
      await onChanged();
    } catch (err: any) {
      setActive(!next);
      toast(err.message);
    }
  };

  const handleIconUpload = async (file?: File | null) => {
    if (!file) return;
    setUploadingIcon(true);
    try {
      const updated = await api.admin.uploadAppIcon(appId, file);
      setDetail(updated);
      toast('อัปเดตรูปไอคอนแอปแล้ว');
      await onChanged();
    } catch (err: any) {
      toast(err.message || 'อัปโหลดรูปไม่สำเร็จ');
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleIconReset = async () => {
    setUploadingIcon(true);
    try {
      const updated = await api.admin.deleteAppIcon(appId);
      setDetail(updated);
      toast('รีเซ็ตรูปไอคอนเป็นค่าเริ่มต้นแล้ว');
      await onChanged();
    } catch (err: any) {
      toast(err.message);
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleAddPackage = async (e: React.FormEvent) => {
    e.preventDefault();
    const d = Math.round(Number(pkgDays));
    const p = Math.round(Number(pkgPrice));
    if (!d || !p || addingPkg) return;
    setAddingPkg(true);
    try {
      await api.admin.createPackage({ appId, days: d, price: p });
      setPkgDays('');
      setPkgPrice('');
      toast(`เพิ่มแพ็กเกจ ${dur(d)} (${p} บาท) แล้ว`);
      await loadDetail(false);
      await onChanged();
    } catch (err: any) {
      toast(err.message || 'เพิ่มแพ็กเกจไม่สำเร็จ');
    } finally {
      setAddingPkg(false);
    }
  };

  const handleUpdatePkgPrice = async (pkgId: string, rawVal: string, oldPrice: number) => {
    const next = Math.round(Number(rawVal));
    if (!Number.isFinite(next) || next < 1 || next === oldPrice) return;
    try {
      await api.admin.updatePackage(pkgId, { price: next });
      toast('อัปเดตราคาแพ็กเกจแล้ว');
      await loadDetail(false);
      await onChanged();
    } catch (err: any) {
      toast(err.message);
    }
  };

  const handleTogglePkg = async (pkgId: string, curPrice: number, curActive: boolean) => {
    try {
      await api.admin.updatePackage(pkgId, { price: curPrice, active: !curActive });
      toast(!curActive ? 'เปิดขายแพ็กเกจแล้ว' : 'ซ่อนแพ็กเกจแล้ว');
      await loadDetail(false);
      await onChanged();
    } catch (err: any) {
      toast(err.message);
    }
  };

  const handleDeletePkg = async (pkgId: string, label: string) => {
    if (!confirm(`ยืนยันลบแพ็กเกจ "${label}" ออกจากแอปนี้?`)) return;
    try {
      await api.admin.deletePackage(pkgId);
      if (openStockPkg === pkgId) setOpenStockPkg(null);
      toast('ลบแพ็กเกจแล้ว');
      await loadDetail(false);
      await onChanged();
    } catch (err: any) {
      toast(err.message);
    }
  };

  const toggleStockDrawer = async (pkgId: string) => {
    if (openStockPkg === pkgId) {
      setOpenStockPkg(null);
      return;
    }
    setOpenStockPkg(pkgId);
    setRevealedPw({});
    const list = await api.admin.accounts(pkgId);
    setPkgAccounts(list);
  };

  const handleAddStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openStockPkg) return;
    try {
      const count = Math.max(1, Math.min(500, Math.round(Number(singleCount) || 1)));
      const res = await api.admin.addAccounts(
        useBulk
          ? { packageId: openStockPkg, bulk: bulkText }
          : {
              packageId: openStockPkg,
              countryCode: stockCountryCodeEnabled ? singleCountryCode.trim() : '',
              phone: singlePhone,
              password: stockPasswordEnabled ? singlePass : '',
              count,
            },
      );
      toast(`เพิ่มแล้ว ${res.added} สิทธิ์/บัญชี`);
      setSingleCountryCode('');
      setSinglePhone('');
      setSinglePass('');
      setSingleCount('1');
      setBulkText('');
      setPkgAccounts(await api.admin.accounts(openStockPkg));
      await loadDetail(false);
      await onChanged();
    } catch (err: any) {
      toast(err.message);
    }
  };

  const handleDeleteApp = async () => {
    if (!detail) return;
    if (!confirm(`ยืนยันลบแอป "${detail.app.name}" และแพ็กเกจทั้งหมดของแอปนี้ออกจากระบบ?`)) return;
    try {
      await api.admin.deleteApp(appId);
      toast(`ลบแอป "${detail.app.name}" เรียบร้อยแล้ว`);
      await onChanged();
      onBack();
    } catch (err: any) {
      toast(err.message);
    }
  };

  if (loading || !detail) {
    return <p className="lead">กำลังโหลดหน้าแก้ไขแอป...</p>;
  }

  const activePkgs = detail.packages.filter((p) => p.active);
  const previewDurations = (activePkgs.length ? activePkgs : detail.packages).map((p) => p.days);
  const previewMinPrice = activePkgs.length ? Math.min(...activePkgs.map((p) => p.price)) : detail.packages[0]?.price ?? null;
  const previewAvail = activePkgs.reduce((s, p) => s + p.available, 0);

  return (
    <div className="appEditorWrap">
      {/* แถบหัวข้อหน้าแก้ไขรายแอป */}
      <div className="appEditorBar">
        <div className="row" style={{ gap: 12 }}>
          <button type="button" className="btn sm ghost" onClick={onBack}>
            ← กลับหน้ารวมแอป
          </button>
          <div className="adminAppIconWrap sm">
            <AppIcon
              app={appId}
              appMeta={{ id: appId, name, short, tone, iconUrl: detail.app.iconUrl }}
              alt={name}
            />
          </div>
          <div>
            <h2 style={{ fontSize: '1.28rem' }}>แก้ไขแอป: {name || detail.app.name}</h2>
            <small className="muted">
              รหัสแอป: <code>{appId}</code> • แพ็กเกจทั้งหมด {detail.packages.length} รายการ
            </small>
          </div>
        </div>

        <div className="row" style={{ gap: 8 }}>
          <button type="button" className={'btn sm ' + (active ? 'ghost' : '')} onClick={handleToggleAppActive}>
            {active ? 'ซ่อนแอปจากหน้าร้าน' : 'เปิดแสดงบนหน้าร้าน'}
          </button>
          <a className="btn sm ghost" href={`/shop?app=${encodeURIComponent(appId)}`} target="_blank" rel="noreferrer">
            ดูหน้าร้าน ↗
          </a>
        </div>
      </div>

      {/* โซนที่ 1: ตัวอย่างการ์ดสด + รูปไอคอนแอป คู่กับฟอร์มตั้งค่าแอป */}
      <div className="appEditorGrid">
        <div className="appPreviewCol">
          <div className="inlineForm" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <b>รูปไอคอนแอป &amp; ตัวอย่างการ์ดหน้าแรก</b>
            <div className="row" style={{ gap: 10 }}>
              <label className="btn sm mediaUploadBtn">
                {uploadingIcon ? 'กำลังอัปโหลด...' : 'อัปโหลด / เปลี่ยนไอคอน'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={uploadingIcon}
                  onChange={(e) => {
                    handleIconUpload(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
              {detail.app.hasCustomIcon && (
                <button type="button" className="btn sm ghost" disabled={uploadingIcon} onClick={handleIconReset}>
                  ใช้รูปมาตรฐานเดิม
                </button>
              )}
            </div>
            <small className="muted">แนะนำรูปสี่เหลี่ยมจัตุรัส PNG / JPG / WEBP ไม่เกิน 5 MB ระบบตัดมุมโค้ง iOS ให้อัตโนมัติ</small>
          </div>

          {/* การ์ดพรีวิวสดเหมือนหน้าแรกทุกประการ */}
          <div className={`lookCard ${tone}`} style={{ pointerEvents: 'none' }}>
            <div className="lookVisual">
              <div className="lookRings" aria-hidden="true">
                <i />
                <i />
                <b className="passGhost" />
              </div>
              {badge && <span className="lookBadge">{badge}</span>}
              <span className="lookSpark" aria-hidden="true">✦</span>
              <StudioAppEmblem
                app={{
                  id: appId,
                  name: name || detail.app.name,
                  short: short || name || detail.app.short,
                  tier: tier || 'VIP',
                  tagChip: tagChip || `${short || name} • ${tier || 'VIP'}`,
                  tone,
                  iconUrl: detail.app.iconUrl,
                }}
              />
              {tagline && <span className="lookEn">{tagline}</span>}
            </div>
            <div className="lookBody">
              <div className="lookTitleRow">
                <h3>{name || 'ชื่อแอป'}</h3>
                <span className={'pill ' + (previewAvail > 0 ? 'ok' : 'warn')}>
                  {previewAvail > 0 ? `ว่าง ${previewAvail}` : 'ตัวอย่าง'}
                </span>
              </div>
              <p>{description || note || 'คำอธิบายแอปจะแสดงตรงนี้'}</p>
              {previewDurations.length > 0 && (
                <div className="lookDurations">
                  {previewDurations.map((d) => (
                    <span key={d}>{dur(d)}</span>
                  ))}
                </div>
              )}
            </div>
            <div className="lookFoot">
              <div>
                <small>เริ่มต้นเพียง</small>
                <b>{previewMinPrice !== null ? `${previewMinPrice} บาท` : '- บาท'}</b>
              </div>
              <span className="lookGo">
                เลือกแพ็กเกจ <NavIcon name="arrow" />
              </span>
            </div>
          </div>
        </div>

        <form className="inlineForm appFormCol" onSubmit={handleSaveApp}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h3 style={{ fontSize: '1.06rem' }}>ข้อมูลและการแสดงผลของแอป</h3>
            <span className={'pill ' + (active ? 'ok' : 'warn')}>
              {active ? 'กำลังแสดงหน้าร้าน' : 'ซ่อนจากหน้าร้านอยู่'}
            </span>
          </div>

          <div className="formgrid">
            <label className="field">
              ชื่อแอปเต็ม *
              <input type="text" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="field">
              ชื่อย่อ (ปุ่มกรอง / ตะกร้า / ใบเสร็จ)
              <input type="text" maxLength={32} value={short} onChange={(e) => setShort(e.target.value)} />
            </label>
            <label className="field">
              ลำดับการแสดงผล (น้อยอยู่ซ้าย/บน)
              <input type="number" min={0} max={999} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
            </label>
          </div>

          <div className="field">
            โทนสีพื้นหลังการ์ดหน้าแรก
            <div className="tonePickerRow">
              {TONE_OPTIONS.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  className={'chipBtn' + (tone === t.value ? ' on' : '')}
                  onClick={() => setTone(t.value)}
                >
                  <i className="toneDot" style={{ background: t.dot }} />
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="formgrid">
            <label className="field">
              ป้ายมุมซ้ายบนการ์ด (Badge)
              <input
                type="text"
                maxLength={22}
                placeholder="เช่น BEST SELLER, ALL + AI, NEW"
                value={badge}
                onChange={(e) => setBadge(e.target.value)}
              />
            </label>
            <label className="field">
              ป้ายระดับบนไอคอน (Tier)
              <input
                type="text"
                maxLength={10}
                placeholder="เช่น SVIP, VIP, PRO"
                value={tier}
                onChange={(e) => setTier(e.target.value)}
              />
            </label>
            <label className="field">
              ป้ายสั้นใต้ไอคอน
              <input
                type="text"
                maxLength={24}
                placeholder="เช่น MT • SVIP"
                value={tagChip}
                onChange={(e) => setTagChip(e.target.value)}
              />
            </label>
          </div>

          <div className="formgrid">
            <label className="field">
              คำโปรยภาษาอังกฤษมุมขวาล่างภาพ
              <input
                type="text"
                maxLength={40}
                placeholder="เช่น Meitu Studio"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
              />
            </label>
            <label className="field">
              คำอธิบายย่อยในหน้าเลือกซื้อ (/shop)
              <input
                type="text"
                maxLength={140}
                placeholder="เช่น แอปแต่งรูป Meitu ระดับ SVIP"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          </div>

          <label className="field">
            คำอธิบายหลักบนการ์ดหน้าแรก
            <textarea
              rows={2}
              maxLength={220}
              placeholder="อธิบายจุดเด่นของแอปนี้สั้นๆ ให้ลูกค้าตัดสินใจง่าย"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <label className="field">
            วิธีเข้าใช้งาน / หมายเหตุเฉพาะของแอปนี้ (แสดงใต้เบอร์+รหัสทันทีเมื่อลูกค้าซื้อแอปนี้)
            <textarea
              rows={3}
              maxLength={1200}
              placeholder="เช่น เลือกล็อกอินด้วยอีเมล/เบอร์จีน กดยอมรับเงื่อนไขก่อนใส่รหัส (เว้นว่างได้หากใช้วิธีมาตรฐานของร้าน)"
              value={loginGuide}
              onChange={(e) => setLoginGuide(e.target.value)}
            />
          </label>

          <div className="row" style={{ justifyContent: 'flex-end', paddingTop: 4 }}>
            <button type="submit" className="btn" disabled={saving}>
              {saving ? 'กำลังบันทึก...' : 'บันทึกข้อมูลแอป'}
            </button>
          </div>
        </form>
      </div>

      {/* โซนที่ 2: แพ็กเกจ ราคา และสต็อกบัญชีของแอปนี้ */}
      <div className="inlineForm" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <h3 style={{ fontSize: '1.08rem' }}>แพ็กเกจ ราคา และสต็อกของ {name || detail.app.name}</h3>
          <p className="muted" style={{ fontSize: '.88rem' }}>
            เพิ่มระยะเวลาเช่า ปรับราคา เปิด/ซ่อนแพ็กเกจ และกดเติมสต็อกบัญชีของแอปนี้ได้จากตารางด้านล่างทันที
          </p>
        </div>

        <form className="pkgAddBar" onSubmit={handleAddPackage}>
          <div className="claimChips" style={{ width: '100%' }}>
            <small className="muted" style={{ alignSelf: 'center', marginRight: 4 }}>
              เลือกวันด่วน:
            </small>
            {QUICK_DAYS.map((d) => (
              <button
                key={d}
                type="button"
                className={'chipBtn' + (pkgDays === String(d) ? ' on' : '')}
                onClick={() => setPkgDays(String(d))}
              >
                {dur(d)}
              </button>
            ))}
          </div>

          <div className="formgrid" style={{ width: '100%' }}>
            <label className="field">
              จำนวนวัน *
              <input
                type="number"
                required
                min={1}
                max={3650}
                placeholder="เช่น 7 หรือ 30"
                value={pkgDays}
                onChange={(e) => setPkgDays(e.target.value)}
              />
            </label>
            <label className="field">
              ราคาขาย (บาท) *
              <input
                type="number"
                required
                min={1}
                max={100000}
                placeholder="เช่น 50"
                value={pkgPrice}
                onChange={(e) => setPkgPrice(e.target.value)}
              />
            </label>
            <button type="submit" className="btn" disabled={addingPkg}>
              {addingPkg ? 'กำลังเพิ่ม...' : '+ เพิ่มแพ็กเกจให้แอปนี้'}
            </button>
          </div>
        </form>

        {detail.packages.length === 0 ? (
          <p className="msg warn">แอปนี้ยังไม่มีแพ็กเกจ กรอกจำนวนวันและราคาด้านบนเพื่อเปิดขายแพ็กเกจแรกได้เลยค่ะ</p>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>ระยะเวลา</th>
                  <th>ราคา (บาท)</th>
                  <th>พร้อมขาย</th>
                  <th>จอง / ขายแล้ว</th>
                  <th>สถานะ</th>
                  <th>จัดการแพ็กเกจ &amp; สต็อก</th>
                </tr>
              </thead>
              <tbody>
                {detail.packages.map((pkg) => {
                  const isOpen = openStockPkg === pkg.id;
                  return (
                    <Fragment key={pkg.id}>
                      <tr>
                        <td>
                          <b>{dur(pkg.days)}</b>
                          <div className="muted" style={{ fontSize: '.75rem' }}>
                            <code>{pkg.id}</code>
                          </div>
                        </td>
                        <td>
                          <input
                            type="number"
                            min={1}
                            defaultValue={pkg.price}
                            aria-label={`ราคา ${dur(pkg.days)}`}
                            onBlur={(e) => handleUpdatePkgPrice(pkg.id, e.target.value, pkg.price)}
                          />
                        </td>
                        <td>
                          <b style={{ color: pkg.available > 0 ? 'var(--ok)' : 'var(--bad)' }}>{pkg.available}</b> บัญชี
                        </td>
                        <td>
                          {pkg.reserved} / {pkg.sold}
                        </td>
                        <td>
                          <span className={'pill ' + (pkg.active ? 'ok' : 'warn')}>
                            {pkg.active ? 'เปิดขาย' : 'ซ่อนอยู่'}
                          </span>
                        </td>
                        <td>
                          <div className="row" style={{ gap: 6 }}>
                            <button type="button" className="btn sm" onClick={() => toggleStockDrawer(pkg.id)}>
                              {isOpen ? 'ซ่อนสต็อก' : `เติม/ดูสต็อก (${pkg.available})`}
                            </button>
                            <button
                              type="button"
                              className="btn sm ghost"
                              onClick={() => handleTogglePkg(pkg.id, pkg.price, pkg.active)}
                            >
                              {pkg.active ? 'ซ่อน' : 'เปิดขาย'}
                            </button>
                            <button
                              type="button"
                              className="linkbtn"
                              style={{ color: 'var(--bad)' }}
                              onClick={() => handleDeletePkg(pkg.id, dur(pkg.days))}
                            >
                              ลบ
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="sub">
                          <td colSpan={6}>
                            <div className="pkgDrawer">
                              <div className="pkgDrawerHead">
                                <b>สต็อกบัญชีแพ็กเกจ {dur(pkg.days)}</b>
                                <label className="row" style={{ fontSize: '.85rem', cursor: 'pointer' }}>
                                  <input
                                    type="checkbox"
                                    checked={useBulk}
                                    onChange={(e) => setUseBulk(e.target.checked)}
                                  />
                                  วางทีละหลายบรรทัด ({stockPasswordEnabled ? 'เบอร์,รหัส' : 'ลิงก์ 1 รายการต่อบรรทัด'})
                                </label>
                              </div>

                              <form className="inlineForm" onSubmit={handleAddStock} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                                {useBulk ? (
                                  <label className="field">
                                    วางรายการบรรทัดละ 1 สิทธิ์ (
                                    {stockPasswordEnabled
                                      ? stockCountryCodeEnabled
                                        ? 'รูปแบบ: +852,เบอร์โทร,รหัสผ่าน'
                                        : 'รูปแบบ: เบอร์โทร,รหัสผ่าน'
                                      : 'ใส่ลิงก์ 1 รายการต่อบรรทัด'}{' '}
                                    • ซ้ำเบอร์เดิมได้)
                                    <textarea
                                      rows={4}
                                      required
                                      placeholder={
                                        stockPasswordEnabled
                                          ? stockCountryCodeEnabled
                                            ? '+852,60791106,pass1234\n+852,51951261,pass5678'
                                            : '0812345678,pass1234\n0898765432,pass5678'
                                          : 'https://example.com/login'
                                      }
                                      value={bulkText}
                                      onChange={(e) => setBulkText(e.target.value)}
                                    />
                                  </label>
                                ) : (
                                  <div className="formgrid">
                                    {stockCountryCodeEnabled && (
                                      <label className="field">
                                        รหัสประเทศ (เช่น +852)
                                        <input
                                          type="text"
                                          maxLength={16}
                                          placeholder="เช่น +852"
                                          value={singleCountryCode}
                                          onChange={(e) => setSingleCountryCode(e.target.value)}
                                        />
                                      </label>
                                    )}
                                    <label className="field">
                                      {stockPasswordEnabled ? 'เบอร์โทร / อีเมลบัญชี' : 'ลิงก์รับเบอร์และรหัส'}
                                      <input
                                        type="text"
                                        required
                                        maxLength={500}
                                        placeholder={
                                          stockPasswordEnabled
                                            ? stockCountryCodeEnabled
                                              ? 'เช่น 60791106'
                                              : 'เช่น 0812345678'
                                            : 'https://example.com/login'
                                        }
                                        value={singlePhone}
                                        onChange={(e) => setSinglePhone(e.target.value)}
                                      />
                                    </label>
                                    {stockPasswordEnabled && (
                                      <label className="field">
                                        รหัสผ่าน
                                        <input
                                          type="text"
                                          required
                                          maxLength={100}
                                          placeholder="รหัสผ่านเข้าแอป"
                                          value={singlePass}
                                          onChange={(e) => setSinglePass(e.target.value)}
                                        />
                                      </label>
                                    )}
                                    <label className="field">
                                      จำนวนคนที่เข้าได้ (สิทธิ์)
                                      <input
                                        type="number"
                                        required
                                        min={1}
                                        max={500}
                                        value={singleCount}
                                        onChange={(e) => setSingleCount(e.target.value)}
                                      />
                                    </label>
                                    <button type="submit" className="btn">
                                      + เติมเข้าสต็อก
                                    </button>
                                  </div>
                                )}
                                {useBulk && (
                                  <div className="row" style={{ justifyContent: 'flex-end' }}>
                                    <button type="submit" className="btn">
                                      + เติมทั้งหมดเข้าสต็อก
                                    </button>
                                  </div>
                                )}
                              </form>

                              {pkgAccounts.length === 0 ? (
                                <p className="muted" style={{ fontSize: '.88rem' }}>ยังไม่มีบัญชีในแพ็กเกจนี้</p>
                              ) : (
                                <div className="scroll">
                                  <table>
                                    <thead>
                                      <tr>
                                        <th>เบอร์ / บัญชี</th>
                                        <th>รหัสผ่าน</th>
                                        <th>สถานะ</th>
                                        <th>ออเดอร์</th>
                                        <th>จัดการ</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {pkgAccounts.slice(0, 50).map((acc) => {
                                        const pw = revealedPw[acc.id];
                                        return (
                                          <tr key={acc.id}>
                                            <td>
                                              <b>
                                                {acc.country_code ? (
                                                  <>
                                                    <span className="pill ok" style={{ marginRight: 6 }}>
                                                      {acc.country_code}
                                                    </span>
                                                    {acc.phone}
                                                  </>
                                                ) : (
                                                  acc.phone
                                                )}
                                              </b>
                                            </td>
                                            <td>
                                              <div className="pwdCell">
                                                <code>{pw ?? '••••••••'}</code>
                                                <button
                                                  type="button"
                                                  className="linkbtn"
                                                  onClick={async () => {
                                                    if (pw) {
                                                      setRevealedPw((prev) => {
                                                        const cp = { ...prev };
                                                        delete cp[acc.id];
                                                        return cp;
                                                      });
                                                    } else {
                                                      const res = await api.admin.accountPassword(acc.id);
                                                      setRevealedPw((prev) => ({ ...prev, [acc.id]: res.password }));
                                                    }
                                                  }}
                                                >
                                                  {pw ? 'ซ่อน' : 'ดูรหัส'}
                                                </button>
                                                {pw && (
                                                  <button type="button" className="linkbtn" onClick={() => copy(pw)}>
                                                    คัดลอก
                                                  </button>
                                                )}
                                              </div>
                                            </td>
                                            <td>
                                              <span
                                                className={
                                                  'pill ' +
                                                  (acc.status === 'available'
                                                    ? 'ok'
                                                    : acc.status === 'disabled'
                                                      ? 'bad'
                                                      : 'warn')
                                                }
                                              >
                                                {acc.status === 'available'
                                                  ? 'พร้อมขาย'
                                                  : acc.status === 'reserved'
                                                    ? 'จองอยู่'
                                                    : acc.status === 'sold'
                                                      ? 'ขายแล้ว'
                                                      : 'ปิดใช้งาน'}
                                              </span>
                                            </td>
                                            <td>{acc.order_code || '-'}</td>
                                            <td>
                                              {(acc.status === 'available' || acc.status === 'disabled') && (
                                                <button
                                                  type="button"
                                                  className="linkbtn"
                                                  style={{ color: 'var(--bad)' }}
                                                  onClick={async () => {
                                                    if (!confirm(`ลบบัญชี ${acc.phone}?`)) return;
                                                    await api.admin.deleteAccount(acc.id);
                                                    setPkgAccounts(await api.admin.accounts(pkg.id));
                                                    await loadDetail(false);
                                                    await onChanged();
                                                  }}
                                                >
                                                  ลบ
                                                </button>
                                              )}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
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
        )}
      </div>

      {/* โซนที่ 3: ลบแอปออกจากระบบ */}
      <div className="inlineForm dangerZone">
        <div>
          <b style={{ color: 'var(--bad)' }}>ลบแอปนี้ออกจากระบบ</b>
          <p className="muted" style={{ fontSize: '.85rem' }}>
            ลบได้เฉพาะแอปที่ยังไม่เคยมีประวัติออเดอร์ หากเคยขายไปแล้วแนะนำให้กด &ldquo;ซ่อนแอปจากหน้าร้าน&rdquo; ด้านบนแทน
          </p>
        </div>
        <button type="button" className="btn sm ghost" style={{ color: 'var(--bad)', borderColor: 'color-mix(in srgb, var(--bad) 35%, transparent)' }} onClick={handleDeleteApp}>
          ลบแอปนี้ถาวร
        </button>
      </div>
    </div>
  );
}
