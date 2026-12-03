import { useEffect, useRef, useState } from 'react';
import { CLAIM_REASONS, appOf, type OrderView, type PublicSettings } from '../../shared/catalog';
import { Bear, Sticker } from './Art';
import { NavIcon } from './Icons';
import { api } from '../lib/api';
import { useMedia } from '../lib/media';
import { burst, clock, copy, dur, floeScale, tier, toast } from '../lib/ui';

/** เวลาเซิร์ฟเวอร์โดยประมาณ (ชดเชยนาฬิกาเครื่องลูกค้าที่อาจเพี้ยน) */
function useServerClock(serverNow: number) {
  const offset = useRef(serverNow - Date.now());
  useEffect(() => {
    offset.current = serverNow - Date.now();
  }, [serverNow]);
  const [now, setNow] = useState(() => Date.now() + offset.current);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset.current), 500);
    return () => clearInterval(t);
  }, []);
  return now;
}

function defaultDeliveryFields(appId: string) {
  const isXingtu = /xvip|xsvip|xingtu|醒图/i.test(`${appId} ${appOf(appId).name}`);
  const isMeitu = /meitu/i.test(`${appId} ${appOf(appId).name}`);
  return {
    countryCode: { enabled: isMeitu, label: 'รหัสประเทศ', link: false },
    phone: { enabled: true, label: isXingtu ? 'ลิงก์รับเบอร์และรหัส' : 'เบอร์โทรเข้าสู่ระบบ', link: isXingtu },
    password: { enabled: !isXingtu, label: 'รหัสผ่าน', link: false },
  };
}

function deliveryFieldsFor(appId: string, settings: PublicSettings | null) {
  const base = defaultDeliveryFields(appId);
  const saved = settings?.deliveryFields?.[appId];
  return {
    countryCode: saved?.countryCode ?? base.countryCode,
    phone: saved?.phone ?? base.phone,
    password: saved?.password ?? base.password,
  };
}

function externalLink(value?: string) {
  if (!value?.trim()) return null;
  try {
    const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(value.trim()) ? value.trim() : `https://${value.trim()}`;
    const url = new URL(candidate);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/** น้ำแข็งบน canvas ให้ปัดออก (เป็นแค่เอฟเฟกต์ รหัสจริงยังไม่ถูกส่งมาจนกว่าจะเปิด) */
function Frost({ onReveal }: { onReveal: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const done = useRef(false);
  useEffect(() => {
    const c = ref.current!;
    const w = c.offsetWidth || 360;
    const h = c.offsetHeight || 168;
    const g = c.getContext('2d')!;
    c.width = w;
    c.height = h;

    const gr = g.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, '#fafdff');
    gr.addColorStop(0.48, '#dfeeff');
    gr.addColorStop(0.78, '#ebf5ff');
    gr.addColorStop(1, '#f7fbff');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);

    const sheen = g.createLinearGradient(0, 0, w * 0.8, h);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,.7)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sheen;
    g.fillRect(0, 0, w, h);

    g.strokeStyle = 'rgba(255,255,255,.95)';
    g.lineWidth = 1.3;
    for (let i = 0; i < 36; i++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const r = 4 + Math.random() * 12;
      g.beginPath();
      for (let a = 0; a < 3; a++) {
        const t = (a * Math.PI) / 3;
        g.moveTo(x - Math.cos(t) * r, y - Math.sin(t) * r);
        g.lineTo(x + Math.cos(t) * r, y + Math.sin(t) * r);
      }
      g.stroke();
    }

    const pw = Math.min(w - 28, 286);
    const ph = 38;
    const px = (w - pw) / 2;
    const py = (h - ph) / 2;
    g.fillStyle = 'rgba(30, 52, 88, 0.82)';
    g.beginPath();
    g.roundRect(px, py, pw, ph, 99);
    g.fill();
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '500 14.5px Anuphan, Mitr, sans-serif';
    g.fillText('❄ ใช้นิ้วหรือเมาส์ปัดน้ำแข็งเพื่อเปิดรหัส', w / 2, h / 2 + 1);

    const cols = Math.ceil(w / 28);
    const total = cols * Math.ceil(h / 28);
    const seen = new Set<number>();
    let down = false;
    let last: { x: number; y: number } | null = null;
    const wipe = (e: PointerEvent) => {
      const b = c.getBoundingClientRect();
      const p = { x: ((e.clientX - b.left) * w) / b.width, y: ((e.clientY - b.top) * h) / b.height };
      const q = last || p;
      g.globalCompositeOperation = 'destination-out';
      g.lineCap = 'round';
      g.lineWidth = 54;
      g.beginPath();
      g.moveTo(q.x, q.y);
      g.lineTo(p.x + 0.1, p.y);
      g.stroke();
      for (let i = 0; i <= 6; i++) {
        const x = q.x + ((p.x - q.x) * i) / 6;
        const y = q.y + ((p.y - q.y) * i) / 6;
        for (let dx = -20; dx <= 20; dx += 20)
          for (let dy = -20; dy <= 20; dy += 20) {
            const X = x + dx;
            const Y = y + dy;
            if (X >= 0 && Y >= 0 && X < w && Y < h) seen.add(((X / 28) | 0) + cols * ((Y / 28) | 0));
          }
      }
      last = p;
      if (seen.size / total > 0.55 && !done.current) {
        done.current = true;
        onReveal();
      }
    };
    c.onpointerdown = (e) => {
      down = true;
      last = null;
      c.setPointerCapture(e.pointerId);
      wipe(e);
    };
    c.onpointermove = (e) => {
      if (down) wipe(e);
    };
    c.onpointerup = c.onpointercancel = () => {
      down = false;
    };
  }, []);
  return <canvas ref={ref} aria-hidden="true" />;
}

const STATUS_NOTE: Record<string, string> = {
  pending_payment: 'รอชำระเงิน',
  manual_review: 'รอร้านตรวจสลิป',
  rejected: 'สลิปไม่ผ่าน ติดต่อ LINE ร้าน',
  cancelled: 'ออเดอร์หมดเวลาแล้ว',
};

export function Delivered({ order, onChange, settings }: { order: OrderView; onChange: (o: OrderView) => void; settings: PublicSettings | null }) {
  const now = useServerClock(order.serverNow);
  const media = useMedia();
  const [busy, setBusy] = useState(false);
  const [fading, setFading] = useState(false);
  const [rating, setRating] = useState(5);
  const [revName, setRevName] = useState('');
  const [revComment, setRevComment] = useState('');
  const [revBusy, setRevBusy] = useState(false);
  const [claimOpenBox, setClaimOpenBox] = useState(false);
  const [claimReason, setClaimReason] = useState(CLAIM_REASONS[0]);
  const [claimBusy, setClaimBusy] = useState(false);
  const vault = useRef<HTMLDivElement>(null);
  const line = settings?.contact.line ?? '@399ucvyg';

  if (!['delivered', 'claim_open', 'claim_closed'].includes(order.status))
    return <p className={'msg ' + (order.status === 'rejected' || order.status === 'cancelled' ? 'bad' : 'warn')}>{STATUS_NOTE[order.status]}</p>;

  const accounts = order.accounts;
  const open = !!(accounts && accounts.length > 0);
  const expectedCount = (order.items ?? []).reduce((s, it) => s + it.qty, 0) || 1;

  const reveal = async () => {
    if (busy || open) return;
    setBusy(true);
    try {
      const o = await api.reveal(order.token);
      setFading(true);
      onChange(o);
      const r = vault.current?.getBoundingClientRect();
      if (r) burst(r.left + r.width / 2, r.top + r.height / 2, 40);
      setTimeout(() => setFading(false), 650);
    } catch (e: any) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };
  const doClaim = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (claimBusy) return;
    setClaimBusy(true);
    try {
      onChange(await api.claim(order.token, claimReason.trim()));
      setClaimOpenBox(false);
      toast('ส่งคำขอเคลมให้ร้านเรียบร้อยแล้ว');
    } catch (err: any) {
      toast(err.message);
    } finally {
      setClaimBusy(false);
    }
  };

  const copyAllAccounts = () => {
    if (!accounts?.length) return;
    const text = accounts
      .map((a, idx) => {
        const fields = deliveryFieldsFor(a.appId, settings);
        const values = [
          ...(fields.countryCode.enabled && a.countryCode ? [`${fields.countryCode.label}: ${a.countryCode}`] : []),
          ...(fields.phone.enabled ? [`${fields.phone.label}: ${a.phone}`] : []),
          ...(fields.password.enabled ? [`${fields.password.label}: ${a.password}`] : []),
        ];
        return `${accounts.length > 1 ? `[${idx + 1}] ` : ''}${appOf(a.appId).name} (${dur(a.days)})\n${values.join('\n')}`;
      })
      .join('\n\n');
    copy(text);
  };

  const doReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revComment.trim() || revBusy) return;
    setRevBusy(true);
    try {
      await api.submitReview(order.token, rating, revComment.trim(), revName.trim() || undefined);
      onChange({ ...order, reviewed: true });
      toast('ขอบคุณสำหรับรีวิวค่ะ! ✦');
    } catch (err: any) {
      toast(err.message || 'ส่งรีวิวไม่สำเร็จ');
    } finally {
      setRevBusy(false);
    }
  };

  const left = (order.claimDeadlineAt ?? 0) - now;
  const maxDays = Math.max(order.days, ...(order.items ?? []).map((x) => x.days));
  const t = tier(maxDays);

  const credRow = (label: string, v?: string, link = false) => {
    const href = link ? externalLink(v) : null;
    return (
      <div className="cred">
        <small>{label}</small>
        <code>{open ? href ? <a className="credLink" href={href} target="_blank" rel="noreferrer">{v}</a> : v : '••••••••'}</code>
        <button type="button" className="btn sm" disabled={!open} onClick={() => v && copy(v)}>
          <NavIcon name="copy" /> คัดลอก
        </button>
      </div>
    );
  };
  const placeholderAppIds = Array.from(new Set((order.items ?? []).map((item) => item.appId)));
  if (placeholderAppIds.length === 0) placeholderAppIds.push(order.appId);
  const copyAllLabel = accounts?.every((account) => {
    const fields = deliveryFieldsFor(account.appId, settings);
    return fields.phone.enabled && fields.password.enabled && !fields.phone.link && !fields.password.link;
  })
    ? 'คัดลอกเบอร์+รหัสทั้งหมด'
    : 'คัดลอกข้อมูลทั้งหมด';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div className="peek">
          <Bear t={t} hide={!open} />
        </div>
        <div className="vault" ref={vault}>
          {open && accounts ? (
            accounts.map((acc, idx) => (
              <div className="acctBlock" key={idx}>
                {accounts.length > 1 && (
                  <div className="acctTag">
                    <span>
                      บัญชีที่ {idx + 1} • {appOf(acc.appId).name} ({dur(acc.days)})
                    </span>
                  </div>
                )}
                {(() => {
                  const fields = deliveryFieldsFor(acc.appId, settings);
                  return <>
                    {fields.countryCode.enabled && acc.countryCode && credRow(fields.countryCode.label, acc.countryCode, fields.countryCode.link)}
                    {fields.phone.enabled && credRow(fields.phone.label, acc.phone, fields.phone.link)}
                    {fields.password.enabled && credRow(fields.password.label, acc.password, fields.password.link)}
                  </>;
                })()}
                {appOf(acc.appId).loginGuide && (
                  <div className="appLoginGuide">
                    <b>วิธีเข้าใช้งาน {appOf(acc.appId).short}:</b>
                    <p>{appOf(acc.appId).loginGuide}</p>
                  </div>
                )}
              </div>
            ))
          ) : (
            placeholderAppIds.map((appId) => {
              const fields = deliveryFieldsFor(appId, settings);
              return (
                <div className="acctBlock" key={appId}>
                  {placeholderAppIds.length > 1 && <div className="acctTag"><span>{appOf(appId).name}</span></div>}
                  {fields.countryCode.enabled && credRow(fields.countryCode.label)}
                  {fields.phone.enabled && credRow(fields.phone.label, undefined, fields.phone.link)}
                  {fields.password.enabled && credRow(fields.password.label)}
                </div>
              );
            })
          )}
          {!open && <Frost onReveal={reveal} />}
          {fading && <canvas style={{ opacity: 0, pointerEvents: 'none' }} aria-hidden="true" />}
        </div>
      </div>
      {!open ? (
        <div className="row">
          <button className="btn sm ghost" onClick={reveal} disabled={busy}>
            ละลายน้ำแข็งทั้งหมด{expectedCount > 1 ? ` (${expectedCount} บัญชี)` : ''}
          </button>
        </div>
      ) : (
        <div className="row">
          <button type="button" className="btn sm ghost" onClick={copyAllAccounts}>
            <NavIcon name="copy" /> {copyAllLabel}
          </button>
        </div>
      )}
      <p className="lead">
        1 บัญชีใช้ได้ 1 อุปกรณ์ และห้ามเปลี่ยนรหัสผ่าน
      </p>
      {order.status === 'claim_open' ? (
        <p className="msg warn">
          ส่งคำขอเคลมแล้ว{order.claimReason ? ` (ปัญหา: ${order.claimReason})` : ''} • ทัก LINE {line} พร้อมเลขออเดอร์ {order.code}
        </p>
      ) : order.status === 'claim_closed' ? (
        <p className="msg ok">
          ร้านดูแลคำขอเคลมเรียบร้อยแล้ว{order.claimNote ? ` — ${order.claimNote}` : ''}
        </p>
      ) : left > 0 ? (
        <div>
          <div className="timerbox">
            <div>
              <p className="muted" style={{ fontWeight: 600, fontSize: '.9rem' }}>
                เข้าสู่ระบบก่อนน้ำแข็งละลาย (เวลารับเคลม)
              </p>
              <p className="timer">{clock(left)}</p>
            </div>
            <div className="floeScene" aria-hidden="true">
              <svg viewBox="0 0 220 124">
                <ellipse cx="110" cy="98" rx="106" ry="22" fill="var(--a1)" opacity=".38" />
                <g className="shrink" style={{ transform: `scale(${floeScale(left)})` }}>
                  <ellipse cx="110" cy="100" rx="92" ry="17" fill="#9bc7f0" />
                  <ellipse cx="110" cy="93" rx="92" ry="16" fill="#ffffff" stroke="#b5d6f6" strokeWidth="1.5" />
                </g>
              </svg>
              <div className="floeMascot">
                {media.mascot ? <Bear t={t} /> : <Sticker name="bear-icecubes" />}
              </div>
            </div>
          </div>
          {!claimOpenBox ? (
            <div className="row">
              <button type="button" className="btn ghost" onClick={() => setClaimOpenBox(true)}>
                เข้าไม่ได้ ขอเคลม
              </button>
              <a className="btn ghost" href="/guide">
                ดูวิธีเข้าสู่ระบบ
              </a>
            </div>
          ) : (
            <form className="claimBox" onSubmit={doClaim}>
              <b>ระบุปัญหาที่พบ (เพื่อให้ร้านส่งบัญชีทดแทนได้เร็วขึ้น)</b>
              <div className="claimChips">
                {CLAIM_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={'chipBtn' + (claimReason === r ? ' on' : '')}
                    onClick={() => setClaimReason(r)}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input
                type="text"
                maxLength={240}
                placeholder="หรือพิมพ์รายละเอียดเพิ่มเติม..."
                value={claimReason}
                onChange={(e) => setClaimReason(e.target.value)}
                required
              />
              <div className="row">
                <button className="btn sm" type="submit" disabled={claimBusy || !claimReason.trim()}>
                  {claimBusy ? 'กำลังส่ง...' : 'ยืนยันส่งคำขอเคลม'}
                </button>
                <button type="button" className="btn sm ghost" onClick={() => setClaimOpenBox(false)}>
                  ยกเลิก
                </button>
              </div>
            </form>
          )}
        </div>
      ) : (
        <p className="msg warn">เลยเวลา 20 นาทีแล้ว ปิดการขอเคลม</p>
      )}

      {open && (
        order.reviewed ? (
          <p className="msg ok">✦ ส่งรีวิวออเดอร์นี้เรียบร้อยแล้ว ขอบคุณที่ไว้วางใจร้านค่ะ</p>
        ) : (
          <form className="reviewForm" onSubmit={doReview}>
            <div className="reviewFormHead">
              <span className="row" style={{ gap: 8 }}>
                <Sticker name="ice-heart" size={30} className="inlineSticker" />
                <b>ให้คะแนนความประทับใจ</b>
              </span>
              <div className="starPicker" role="radiogroup" aria-label="คะแนนดาว">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={n === rating}
                    className={n <= rating ? 'on' : ''}
                    onClick={() => setRating(n)}
                    aria-label={`${n} ดาว`}
                  >
                    ★
                  </button>
                ))}
              </div>
            </div>
            <div className="reviewFormFields">
              <input
                type="text"
                maxLength={30}
                placeholder="ชื่อเล่นที่ต้องการแสดง (ไม่บังคับ)"
                value={revName}
                onChange={(e) => setRevName(e.target.value)}
              />
              <textarea
                rows={2}
                maxLength={280}
                placeholder="เล่าประสบการณ์ใช้งาน เช่น ได้รหัสไวมาก เข้าใช้งานได้ทันที..."
                value={revComment}
                onChange={(e) => setRevComment(e.target.value)}
                required
              />
            </div>
            <div className="row">
              <button className="btn sm" type="submit" disabled={revBusy || !revComment.trim()}>
                {revBusy ? 'กำลังส่ง...' : 'ส่งรีวิวผู้ซื้อจริง'}
              </button>
            </div>
          </form>
        )
      )}
    </div>
  );
}
