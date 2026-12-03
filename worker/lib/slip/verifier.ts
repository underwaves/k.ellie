import { decryptSecret, sha256Hex } from '../crypto';
import type { Env } from '../../env';

/** ข้อมูลที่อ่านได้จากสลิป (มาจากผู้ให้บริการตรวจสลิปฝั่งเซิร์ฟเวอร์เท่านั้น) */
export interface SlipData {
  transRef: string;
  amount: number;
  /** เลขบัญชีหรือพร้อมเพย์ผู้รับ อาจถูกปิดบางหลักด้วย x */
  receiverAccount: string;
  receiverName?: string;
  /** ผู้ให้บริการตรวจบัญชีผู้รับเทียบกับบัญชีร้านที่ผูกไว้ให้แล้ว (เช่น SlipOK log:true) */
  receiverVerifiedByProvider?: boolean;
  transferredAt: number;
  raw?: unknown;
}

export type VerifyResult =
  | { kind: 'ok'; data: SlipData }
  /** ผู้ให้บริการยืนยันว่าไม่ผ่านในขั้นตอนที่ระบุ (0=QR, 1=ซ้ำ, 2=ผู้รับผิด, 3=ยอดผิด, 4=เวลาผิด) */
  | { kind: 'rejected'; failedAt: number; reason: string; raw?: unknown }
  /** ผู้ให้บริการยืนยันว่าอ่านไม่ได้หรือไม่ใช่สลิปจริง */
  | { kind: 'unreadable'; reason: string; raw?: unknown }
  /** โหมดตรวจเอง หรือผู้ให้บริการล่ม/หมดโควตา ให้ส่งเข้าคิวร้านตรวจเอง */
  | { kind: 'unavailable'; reason: string; raw?: unknown };

export interface VerifyInput {
  image: Uint8Array;
  contentType: string;
  expectedAmount: number;
  configuredReceiver: string;
  now: number;
}

export interface SlipVerifier {
  name: string;
  verify(input: VerifyInput): Promise<VerifyResult>;
}

export interface SlipProviderConfig {
  provider: 'auto' | 'manual' | 'easyslip' | 'slipok' | 'thunder' | 'mock';
  apiKeyEnc?: string;
  branchId?: string;
}

/**
 * ตัวจำลองสำหรับพัฒนาบนเครื่องเท่านั้น:
 * เลขอ้างอิง = SHA-256 ของไฟล์ ดังนั้นอัปโหลดรูปเดิมซ้ำจะถูกจับว่า "สลิปเคยใช้แล้ว"
 */
export const mockVerifier: SlipVerifier = {
  name: 'mock',
  async verify({ image, expectedAmount, configuredReceiver, now }) {
    return {
      kind: 'ok',
      data: {
        transRef: 'MOCK-' + (await sha256Hex(image)).slice(0, 24),
        amount: expectedAmount,
        receiverAccount: configuredReceiver,
        transferredAt: now,
      },
    };
  },
};

const manualQueueVerifier = (reason = 'รอร้านตรวจสอบสลิป'): SlipVerifier => ({
  name: 'manual',
  async verify() {
    return { kind: 'unavailable', reason };
  },
});

function imageBlob(image: Uint8Array, contentType: string) {
  const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
  return { blob: new Blob([new Uint8Array(image)], { type: contentType }), filename: `slip.${ext}` };
}

function parseTimestamp(val: unknown, fallbackNow: number): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val > 1e12 ? val : val * 1000;
  if (typeof val === 'string' && val.trim()) {
    const t = Date.parse(val);
    if (!Number.isNaN(t)) return t;
  }
  return fallbackNow;
}

const VERIFY_TIMEOUT_MS = 15_000;

/** EasySlip API v1 (https://developer.easyslip.com/api/v1/verify) */
function easySlipVerifier(apiKey: string): SlipVerifier {
  return {
    name: 'easyslip',
    async verify({ image, contentType, now }) {
      const { blob, filename } = imageBlob(image, contentType);
      const fd = new FormData();
      fd.append('file', blob, filename);
      const res = await fetch('https://developer.easyslip.com/api/v1/verify', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: fd,
        signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      });
      const json = (await res.json().catch(() => null)) as any;
      if (res.status === 400 || res.status === 404 || json?.message === 'slip_not_found' || json?.message === 'qrcode_not_found') {
        return { kind: 'unreadable', reason: 'อ่าน QR บนสลิปไม่ได้', raw: json };
      }
      if (!res.ok || json?.status !== 200 || !json?.data) {
        return { kind: 'unavailable', reason: 'ผู้ให้บริการตรวจสลิปขัดข้องชั่วคราว', raw: json };
      }
      const d = json.data;
      const recv =
        d?.receiver?.account?.bank?.account ||
        d?.receiver?.account?.proxy?.account ||
        '';
      return {
        kind: 'ok',
        data: {
          transRef: String(d.transRef || ''),
          amount: Number(d?.amount?.amount ?? 0),
          receiverAccount: String(recv),
          receiverName: d?.receiver?.account?.name?.th || d?.receiver?.account?.name?.en,
          transferredAt: parseTimestamp(d.date, now),
          raw: json,
        },
      };
    },
  };
}

/** Thunder Solution API v1 (https://api.thunder.in.th/v1/verify) */
function thunderVerifier(apiKey: string): SlipVerifier {
  return {
    name: 'thunder',
    async verify({ image, contentType, now }) {
      const { blob, filename } = imageBlob(image, contentType);
      const fd = new FormData();
      fd.append('file', blob, filename);
      const res = await fetch('https://api.thunder.in.th/v1/verify', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: fd,
        signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      });
      const json = (await res.json().catch(() => null)) as any;
      if (res.status === 400 || res.status === 404) {
        return { kind: 'unreadable', reason: 'อ่าน QR บนสลิปไม่ได้', raw: json };
      }
      if (!res.ok || !json?.data) {
        return { kind: 'unavailable', reason: 'ผู้ให้บริการตรวจสลิปขัดข้องชั่วคราว', raw: json };
      }
      const d = json.data;
      const recv =
        d?.receiver?.account?.bank?.account ||
        d?.receiver?.account?.proxy?.account ||
        '';
      return {
        kind: 'ok',
        data: {
          transRef: String(d.transRef || ''),
          amount: Number(d?.amount?.amount ?? d?.amount ?? 0),
          receiverAccount: String(recv),
          receiverName: d?.receiver?.account?.name?.th || d?.receiver?.account?.name?.en,
          transferredAt: parseTimestamp(d.date, now),
          raw: json,
        },
      };
    },
  };
}

/** รองรับทั้งกรอกเลข Branch ID ล้วน (เช่น 12345) หรือวาง URL เต็มจากหน้า SlipOK */
export function normalizeSlipOkBranchId(raw: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  const m = s.match(/\/apikey\/([A-Za-z0-9_-]+)/i);
  if (m) return m[1];
  const clean = s.replace(/\/+$/, '').split('/').pop() || '';
  return /^[A-Za-z0-9_-]{1,40}$/.test(clean) ? clean : '';
}

/** เช็กการเชื่อมต่อและจำนวนโควต้าคงเหลือของ SlipOK (ไม่หักโควต้าสลิป) */
export async function checkSlipOkQuota(apiKey: string, rawBranchId: string) {
  const branchId = normalizeSlipOkBranchId(rawBranchId);
  if (!branchId) throw new Error('กรุณากรอก SlipOK Branch ID หรือวาง API URL จาก SlipOK');
  if (!apiKey) throw new Error('กรุณากรอก SlipOK API Key');
  const res = await fetch(`https://api.slipok.com/api/line/apikey/${encodeURIComponent(branchId)}/quota`, {
    method: 'GET',
    headers: { 'x-authorization': apiKey },
    signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => null)) as any;
  if (!res.ok || !json?.success || !json?.data) {
    throw new Error(json?.message || `เชื่อมต่อ SlipOK ไม่สำเร็จ (HTTP ${res.status}) ตรวจ Branch ID และ API Key อีกครั้ง`);
  }
  return {
    branchId,
    quota: Number(json.data.quota ?? 0),
    overQuota: Number(json.data.overQuota ?? 0),
  };
}

/** SlipOK API — รองรับแพ็กเกจฟรี 100 สลิป/เดือน และแพ็กเกจปกติ (https://api.slipok.com/api/line/apikey/:branchId) */
export function slipOkVerifier(apiKey: string, rawBranchId: string): SlipVerifier {
  const branchId = normalizeSlipOkBranchId(rawBranchId);
  return {
    name: 'slipok',
    async verify({ image, contentType, expectedAmount, now }) {
      if (!branchId) return { kind: 'unavailable', reason: 'ยังไม่ได้ตั้ง Branch ID ของ SlipOK' };
      const { blob, filename } = imageBlob(image, contentType);
      const fd = new FormData();
      fd.append('files', blob, filename);
      fd.append('amount', String(expectedAmount));
      fd.append('log', 'true');
      const res = await fetch(`https://api.slipok.com/api/line/apikey/${encodeURIComponent(branchId)}`, {
        method: 'POST',
        headers: { 'x-authorization': apiKey },
        body: fd,
        signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      });
      const json = (await res.json().catch(() => null)) as any;
      const code = Number(json?.code ?? 0);

      // รหัสข้อผิดพลาดมาตรฐานของ SlipOK
      if (code === 1007 || code === 1008 || code === 1011) {
        return { kind: 'rejected', failedAt: 0, reason: json?.message || 'ไม่พบ QR สลิป หรือ QR หมดอายุแล้ว', raw: json };
      }
      if (code === 1010) {
        return {
          kind: 'rejected',
          failedAt: 0,
          reason: json?.message || 'ธนาคารกำลังอัปเดตข้อมูลสลิป กรุณารอ 1–3 นาทีแล้วกดส่งสลิปใหม่อีกครั้ง',
          raw: json,
        };
      }
      if (code === 1012) {
        return { kind: 'rejected', failedAt: 1, reason: 'สลิปนี้ถูกใช้ไปแล้ว', raw: json };
      }
      if (code === 1013) {
        return { kind: 'rejected', failedAt: 3, reason: 'ยอดเงินในสลิปไม่ตรงกับราคาออเดอร์', raw: json };
      }

      const d = json?.data;
      // กรณี 1014: SlipOK แจ้งว่าไม่ตรงบัญชีที่ผูกใน LINE SlipOK (มักเกิดเมื่อลูกค้าโอนเข้าพร้อมเพย์ที่ตั้งในเว็บแต่ยังไม่ได้ผูกเพิ่มใน SlipOK)
      // หาก SlipOK คืนข้อมูลสลิปจริงจากธนาคาร (d.transRef) ให้ส่งต่อให้ระบบเราเทียบกับเลขบัญชี/พร้อมเพย์ที่ตั้งในหลังบ้านเองอย่างปลอดภัย
      if (code === 1014) {
        if (d && d.transRef) {
          const recv = d?.receiver?.account?.value || d?.receiver?.proxy?.value || '';
          return {
            kind: 'ok',
            data: {
              transRef: String(d.transRef),
              amount: Number(d.amount ?? 0),
              receiverAccount: String(recv),
              receiverName: d?.receiver?.displayName || d?.receiver?.name,
              receiverVerifiedByProvider: false,
              transferredAt: parseTimestamp(
                d.transTimestamp || (d.transDate && d.transTime ? `${d.transDate}T${d.transTime}+07:00` : ''),
                now,
              ),
              raw: json,
            },
          };
        }
        return { kind: 'rejected', failedAt: 2, reason: 'โอนเข้าบัญชีอื่นที่ไม่ใช่บัญชีของร้าน', raw: json };
      }

      if (res.ok && json?.success && d && d.transRef) {
        const recv = d?.receiver?.account?.value || d?.receiver?.proxy?.value || '';
        return {
          kind: 'ok',
          data: {
            transRef: String(d.transRef),
            amount: Number(d.amount ?? 0),
            receiverAccount: String(recv),
            receiverName: d?.receiver?.displayName || d?.receiver?.name,
            receiverVerifiedByProvider: true,
            transferredAt: parseTimestamp(
              d.transTimestamp || (d.transDate && d.transTime ? `${d.transDate}T${d.transTime}+07:00` : ''),
              now,
            ),
            raw: json,
          },
        };
      }

      if (!res.ok || !json?.success) {
        return { kind: 'unavailable', reason: json?.message || 'โควต้า SlipOK เต็มหรือระบบขัดข้องชั่วคราว', raw: json };
      }
      return { kind: 'unreadable', reason: 'อ่านข้อมูลสลิปไม่ได้', raw: json };
    },
  };
}

/**
 * สร้างตัวตรวจสลิปจากค่าที่ร้านตั้งในหลังบ้าน (หรือ fallback จาก Environment Variables)
 * - ใน production จะไม่ใช้ mock เด็ดขาด
 */
export async function resolveVerifier(env: Env, cfg?: SlipProviderConfig): Promise<SlipVerifier> {
  const mode = (cfg?.provider && cfg.provider !== 'auto' ? cfg.provider : env.SLIP_PROVIDER || 'mock').toLowerCase();

  if (mode === 'mock') {
    return env.ENVIRONMENT === 'production' ? manualQueueVerifier() : mockVerifier;
  }
  if (mode === 'manual') {
    return manualQueueVerifier();
  }

  let apiKey = env.SLIP_API_KEY || '';
  if (cfg?.apiKeyEnc && env.ACCOUNT_ENC_KEY) {
    try {
      apiKey = await decryptSecret(env.ACCOUNT_ENC_KEY, cfg.apiKeyEnc);
    } catch {}
  }
  if (!apiKey) return manualQueueVerifier('ยังไม่ได้ใส่ API Key ผู้ให้บริการตรวจสลิป');

  if (mode === 'easyslip') return easySlipVerifier(apiKey);
  if (mode === 'thunder') return thunderVerifier(apiKey);
  if (mode === 'slipok') return slipOkVerifier(apiKey, cfg?.branchId || '');

  return manualQueueVerifier(`ไม่รู้จักผู้ให้บริการตรวจสลิป: ${mode}`);
}

export function makeVerifier(env: Env): SlipVerifier {
  const provider = (env.SLIP_PROVIDER || 'mock').toLowerCase();
  if (provider === 'mock') {
    return env.ENVIRONMENT === 'production' ? manualQueueVerifier() : mockVerifier;
  }
  if (provider === 'easyslip' && env.SLIP_API_KEY) return easySlipVerifier(env.SLIP_API_KEY);
  if (provider === 'thunder' && env.SLIP_API_KEY) return thunderVerifier(env.SLIP_API_KEY);
  return manualQueueVerifier();
}

/**
 * เทียบบัญชีผู้รับบนสลิปกับบัญชีร้าน
 * สลิปมักปิดบางหลัก (เช่น xxx-x-x1234-x) จึงเทียบเฉพาะหลักที่มองเห็น โดยจัดตำแหน่งจากท้าย
 * และต้องเห็นอย่างน้อย 3-4 หลักจึงถือว่าตรง
 */
export function receiverMatches(slipAccount: string, configured: string[]): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^0-9x*]/g, '').replace(/\*/g, 'x');
  const slip = norm(slipAccount);
  if (!slip) return false;
  return configured.some((c) => {
    const want = norm(c).replace(/x/g, '');
    if (want.length < 6) return false;
    let seen = 0;
    for (let i = 1; i <= slip.length; i++) {
      const s = slip[slip.length - i];
      const w = want[want.length - i];
      if (s === 'x') continue;
      if (w === undefined || s !== w) return false;
      seen++;
    }
    return seen >= 4;
  });
}
