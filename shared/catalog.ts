// ข้อมูลที่ใช้ร่วมกันระหว่างหน้าบ้านและเซิร์ฟเวอร์ (รายการแอปและราคาจริงอยู่ในฐานข้อมูล D1)
export const CLAIM_MS = 20 * 60 * 1000;

export type AppId = string;
export type CardTone = 'iceRose' | 'icePeriwinkle' | 'iceMist';

export interface AppDTO {
  id: string;
  name: string;
  short: string;
  tagline: string;
  badge: string;
  tier: string;
  tagChip: string;
  tone: CardTone;
  description: string;
  note: string;
  loginGuide: string;
  iconUrl: string | null;
  active: boolean;
  sortOrder: number;
}

export const APPS: AppDTO[] = [
  {
    id: 'meitu',
    name: 'Meitu SVIP',
    short: 'Meitu SVIP',
    tagline: 'Meitu Studio',
    badge: 'BEST SELLER',
    tier: 'SVIP',
    tagChip: 'MT • SVIP',
    tone: 'iceRose',
    description: 'ปลดล็อกฟิลเตอร์ รีทัชผิวใส และเครื่องมือแต่งรูประดับโปรครบทุกชิ้น เลือกได้ตั้งแต่รายวันถึงรายปี',
    note: 'แอปแต่งรูป Meitu ระดับ SVIP',
    loginGuide: '',
    iconUrl: null,
    active: true,
    sortOrder: 1,
  },
  {
    id: 'xsvip',
    name: '醒图 Xingtu SVIP',
    short: 'Xingtu SVIP',
    tagline: 'Xingtu All-Access',
    badge: 'ALL + AI',
    tier: 'SVIP',
    tagChip: '醒图 • ALL+AI',
    tone: 'icePeriwinkle',
    description: 'แอปแต่งรูปโทนเกาหลียอดฮิต ใช้งานได้ครบทั้งหมดรวมฟีเจอร์ AI (ไม่ใช่แอป Hypic)',
    note: 'ใช้ได้ทั้งหมด (All) และไม่ใช่แอป Hypic',
    loginGuide: '',
    iconUrl: null,
    active: true,
    sortOrder: 2,
  },
  {
    id: 'xvip',
    name: '醒图 Xingtu VIP',
    short: 'Xingtu VIP',
    tagline: 'Xingtu Essential',
    badge: 'CLEAN TONE',
    tier: 'VIP',
    tagChip: '醒图 • VIP',
    tone: 'iceMist',
    description: 'สายคุมโทนแสงสีและปรับผิวละมุนแบบคลีนๆ ในราคาย่อมเยา (ไม่รวมฟีเจอร์ AI)',
    note: 'ไม่มีฟีเจอร์ AI และไม่ใช่แอป Hypic',
    loginGuide: '',
    iconUrl: null,
    active: true,
    sortOrder: 3,
  },
];

export const RULES = [
  '1 บัญชีหรือรหัส ใช้งานได้ 1 อุปกรณ์เท่านั้น',
  'ดูให้ดีก่อนสั่งซื้อ หากสั่งผิดจะไม่คืนเงิน แต่เปลี่ยนเป็นตัวเลือกที่ราคาเท่ากันหรือต่ำกว่าได้',
  'Xingtu เป็นแอปของจีน และไม่ใช่แอป Hypic',
  'ได้เบอร์แล้วรบกวนเข้าทันที หากไม่เข้าภายใน 20 นาที แล้วเข้าไม่ได้ จะไม่รับเคลม',
  'ทำตามวิธีเข้าสู่ระบบที่ร้านให้ไว้ ไม่เข้าใจสอบถามได้',
  'ห้ามเปลี่ยนรหัสผ่าน หากไม่ทำตามกฎ ร้านขอปรับเงิน',
];

// ลำดับการตรวจสลิป [ข้อความผ่าน, ข้อความไม่ผ่าน]
export const CHECKS: [string, string][] = [
  ['อ่าน QR บนสลิป', 'อ่านสลิปไม่ได้'],
  ['สลิปยังไม่เคยใช้', 'สลิปนี้ถูกใช้ไปแล้ว'],
  ['บัญชีผู้รับตรง', 'โอนเข้าบัญชีอื่น'],
  ['ยอดเงินตรง', 'ยอดเงินไม่ตรงกับราคาแพ็กเกจ'],
  ['เวลาโอนถูกต้อง', 'สลิปโอนก่อนสร้างออเดอร์นี้'],
];

export const CLAIM_REASONS = [
  'รหัสผ่านไม่ถูกต้อง',
  'เข้าไม่ได้ / ล็อกอินเต็มอุปกรณ์',
  'สถานะ VIP / SVIP ไม่ขึ้น',
  'ติดหน้ายืนยันตัวตน / เด้งออก',
];

let runtimeApps: AppDTO[] = APPS;

export function setRuntimeApps(list: AppDTO[] | undefined) {
  if (Array.isArray(list) && list.length > 0) {
    runtimeApps = list;
  }
}

export function getRuntimeApps(): AppDTO[] {
  return runtimeApps;
}

export function appOf(id: string, list: AppDTO[] = runtimeApps): AppDTO {
  const found = list.find((a) => a.id === id) ?? APPS.find((a) => a.id === id);
  if (found) return found;
  const clean = id || 'app';
  return {
    id: clean,
    name: clean.toUpperCase(),
    short: clean.toUpperCase(),
    tagline: '',
    badge: 'POPULAR',
    tier: 'VIP',
    tagChip: clean.toUpperCase(),
    tone: 'icePeriwinkle',
    description: '',
    note: '',
    loginGuide: '',
    iconUrl: null,
    active: true,
    sortOrder: 99,
  };
}

export type OrderStatus =
  | 'pending_payment'
  | 'delivered'
  | 'manual_review'
  | 'claim_open'
  | 'claim_closed'
  | 'rejected'
  | 'cancelled';

export interface PackageDTO {
  id: string;
  appId: AppId;
  days: number;
  price: number;
  available: number;
}

export interface OrderItemDTO {
  packageId: string;
  appId: AppId;
  days: number;
  qty: number;
  unitPrice: number;
}

export interface DeliveredAccountDTO {
  packageId: string;
  appId: AppId;
  days: number;
  countryCode?: string;
  phone: string;
  password: string;
  expiresAt: number | null;
}

export interface OrderView {
  code: string;
  token: string;
  appId: AppId;
  days: number;
  price: number;
  couponCode: string | null;
  discount: number;
  items: OrderItemDTO[];
  status: OrderStatus;
  createdAt: number;
  reservedUntil: number;
  deliveredAt: number | null;
  claimDeadlineAt: number | null;
  expiresAt: number | null;
  revealed: boolean;
  reviewed: boolean;
  claimReason?: string | null;
  claimNote?: string | null;
  credentials: { phone: string; password: string } | null;
  accounts: DeliveredAccountDTO[] | null;
  serverNow: number;
}

export interface ReviewDTO {
  id: string;
  customerName: string;
  rating: number;
  comment: string;
  packageLabel: string;
  createdAt: number;
}

export interface DeliveryFieldOption {
  enabled: boolean;
  label: string;
  link: boolean;
}

export interface AppDeliveryFields {
  countryCode?: DeliveryFieldOption;
  phone: DeliveryFieldOption;
  password: DeliveryFieldOption;
}

export interface CouponPreviewDTO {
  code: string;
  type: 'fixed' | 'percent';
  value: number;
  discount: number;
  finalPrice: number;
}

export interface SlipResultDTO {
  ok: boolean;
  status: 'passed' | 'rejected' | 'manual_review' | 'already';
  failedAt?: number;
  reason?: string;
  order: OrderView;
}

export type MediaSlot = 'mascot' | 'meitu' | 'xvip' | 'xsvip';

export interface PublicSettings {
  payment: { bankName: string; accountName: string; accountNumber: string; promptPay: string; hasQr: boolean };
  guide: {
    steps: string[];
    note: string;
    appGuides: Record<string, {
      title: string;
      note: string;
      steps: string[];
      images: { id: string; src: string; caption: string }[];
    }>;
  };
  deliveryFields?: Record<string, AppDeliveryFields>;
  contact: { line: string; x: string; fb: string };
  store: { announcement: string; isOpen: boolean; closedMessage: string };
  media: Partial<Record<MediaSlot, string>>;
  mockSlips: boolean;
}
