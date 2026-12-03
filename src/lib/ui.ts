import { CLAIM_MS } from '../../shared/catalog';

export const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const dur = (d: number) => (d === 365 ? '1 ปี' : d + ' วัน');
export const when = (t: number) => new Date(t).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
export const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
};
export const floeScale = (ms: number) => 0.35 + 0.65 * Math.max(0, Math.min(1, ms / CLAIM_MS));
export const tier = (d: number) => (d <= 3 ? 0 : d <= 7 ? 1 : d <= 30 ? 2 : 3);
export const SAY = ['ใช้สั้นๆ ผูกโบว์ก็พอ', 'พันผ้าพันคอกันหนาว', 'ใส่หมวกแล้ว อยู่ยาวได้', 'สวมมงกุฎ ใช้กันทั้งปี'];
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- ข้อความแจ้งเตือน ----------
type ToastFn = (t: string) => void;
let toastImpl: ToastFn = () => {};
export const setToast = (f: ToastFn) => (toastImpl = f);
export const toast = (t: string) => toastImpl(t);

export function copy(v: string) {
  (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(
    () => toast('คัดลอก ' + v + ' แล้ว'),
    () => toast('คัดลอกไม่ได้ กดค้างที่ข้อความ: ' + v),
  );
}

// ---------- เกล็ดหิมะกระจาย (ตัวจริงอยู่ใน Snow.tsx) ----------
type BurstFn = (x: number, y: number, n: number) => void;
let burstImpl: BurstFn = () => {};
export const setBurst = (f: BurstFn) => (burstImpl = f);
export const burst = (x: number, y: number, n: number) => burstImpl(x, y, n);

// ---------- ออเดอร์ที่ซื้อจากเครื่องนี้ (เก็บเฉพาะโทเคน) ----------
const KEY = 'ellie-orders-v1';
export function myTokens(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((t) => /^[0-9a-f]{64}$/.test(t)) : [];
  } catch {
    return [];
  }
}
export function rememberToken(t: string) {
  const list = [t, ...myTokens().filter((x) => x !== t)].slice(0, 50);
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {}
}
export function forgetToken(t: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify(myTokens().filter((x) => x !== t)));
  } catch {}
}
