import type { AppDeliveryFields, MediaSlot, PublicSettings } from '../../shared/catalog';
import { HttpError } from '../env';
import { encryptSecret } from '../lib/crypto';
import { isValidDiscordWebhook, isValidTelegramChatId, isValidTelegramToken, type NotifyConfig } from '../lib/notify';
import { normalizeSlipOkBranchId, type SlipProviderConfig } from '../lib/slip/verifier';

export const MEDIA_SLOTS: MediaSlot[] = ['mascot', 'meitu', 'xvip', 'xsvip'];

export interface Settings {
  payment: { bankName: string; accountName: string; accountNumber: string; promptPay: string; qrKey: string };
  guide: {
    steps: string[];
    note: string;
    appGuides: Record<string, {
      title: string;
      note: string;
      steps: string[];
      images: { id: string; key?: string; src?: string; caption: string }[];
    }>;
  };
  deliveryFields: Record<string, AppDeliveryFields>;
  contact: { line: string; x: string; fb: string };
  store: { announcement: string; isOpen: boolean; closedMessage: string };
  media: Record<MediaSlot, string>;
  slipApi: SlipProviderConfig;
  notify: NotifyConfig;
}

const DEFAULT_GUIDE_STEPS = [
  'เปิดแอปที่สั่งซื้อ (Meitu หรือ 醒图 Xingtu) แล้วไปที่หน้าโปรไฟล์ / เข้าสู่ระบบ',
  'เลือกเข้าสู่ระบบด้วยเบอร์โทรศัพท์และรหัสผ่าน (ตามภูมิภาคของบัญชีที่ได้รับ)',
  'คัดลอกเบอร์โทรและรหัสผ่านจากหน้าออเดอร์ไปวางให้ถูกต้อง (ห้ามเปลี่ยนรหัสผ่านเด็ดขาด)',
  'ตรวจสอบสถานะ VIP / SVIP และเข้าใช้งานภายใน 20 นาทีแรกหลังได้รับรหัส หากติดปัญหาทัก LINE ร้านได้ทันที',
];

const DEFAULT_APP_GUIDES: Settings['guide']['appGuides'] = {
  meitu: {
    title: 'Meitu',
    note: 'ทำตามภาพทีละขั้นตอน เลือกเข้าสู่ระบบด้วย SMS ก่อน แล้วเลือกล็อกอินด้วยรหัสผ่าน หากระบบถามรหัสประเทศ ให้ใช้รหัสที่ร้านแจ้ง',
    steps: [
      'เปิด Meitu แล้วแตะไอคอนข้อความเพื่อเข้าสู่ระบบด้วย SMS หากไม่เห็นหน้านี้ ให้ไปขั้นตอนที่ 2',
      'เลือก “ล็อกอินด้วยรหัสผ่าน”',
      'เลือกรหัสประเทศตามที่ร้านแจ้ง',
      'กรอกเบอร์โทรและรหัสผ่านที่ร้านส่งให้ แล้วเข้าสู่ระบบ',
    ],
    images: [{ id: 'meitu-guide-1', src: '/guide/meitu.png', caption: 'ขั้นตอนเข้าสู่ระบบ Meitu' }],
  },
  xingtu: {
    title: 'Xingtu (醒图)',
    note: 'Xingtu จะส่งรหัสยืนยันทาง SMS ในขั้นตอนเข้าสู่ระบบ กรุณาแจ้งร้านเมื่อพร้อมรับรหัส แล้วกรอกรหัส 4 หลักที่ร้านส่งให้',
    steps: [
      'เปิดหน้าโปรไฟล์แล้วแตะ “เข้าสู่ระบบทันที”',
      'เลือกเข้าสู่ระบบด้วยบัญชีเดิม / กู้คืนบัญชี',
      'กรอกรหัสประเทศและเบอร์โทรตามที่ร้านแจ้ง',
      'เลือกรหัสประเทศที่ร้านแจ้งให้',
      'เมื่อถึงหน้ารับรหัส SMS ให้แจ้งร้านว่าพร้อมรับรหัส',
      'กรอกรหัสยืนยัน 4 หลักที่ร้านส่งให้ แล้วเริ่มใช้งานได้เลย',
    ],
    images: [
      { id: 'xingtu-guide-1', src: '/guide/xingtu-1.png', caption: 'ขั้นตอนที่ 1–3: เริ่มเข้าสู่ระบบและกรอกเบอร์โทร' },
      { id: 'xingtu-guide-2', src: '/guide/xingtu-2.png', caption: 'ขั้นตอนที่ 4–6: เลือกรหัสประเทศ รับ SMS และกรอกรหัสยืนยัน' },
    ],
  },
};

function defaultAppDeliveryFields(appId: string): AppDeliveryFields {
  const isXingtu = /xvip|xsvip|xingtu|醒图/i.test(appId);
  const isMeitu = /meitu/i.test(appId);
  return {
    countryCode: { enabled: isMeitu, label: 'รหัสประเทศ', link: false },
    phone: { enabled: true, label: isXingtu ? 'ลิงก์รับเบอร์และรหัส' : 'เบอร์โทรเข้าสู่ระบบ', link: isXingtu },
    password: { enabled: !isXingtu, label: 'รหัสผ่าน', link: false },
  };
}

const DEFAULT_DELIVERY_FIELDS: Settings['deliveryFields'] = {
  meitu: defaultAppDeliveryFields('meitu'),
  xvip: defaultAppDeliveryFields('xvip'),
  xsvip: defaultAppDeliveryFields('xsvip'),
};

const DEFAULTS: Settings = {
  payment: { bankName: '', accountName: '', accountNumber: '', promptPay: '', qrKey: '' },
  guide: {
    steps: DEFAULT_GUIDE_STEPS,
    note: 'ทำตามขั้นตอนด้านล่างเพื่อเข้าใช้งานได้ทันที (1 บัญชีต่อ 1 อุปกรณ์)',
    appGuides: DEFAULT_APP_GUIDES,
  },
  deliveryFields: DEFAULT_DELIVERY_FIELDS,
  contact: { line: '@399ucvyg', x: 'Kazjoch1', fb: 'Ellie Lyn' },
  store: { announcement: '', isOpen: true, closedMessage: 'ร้านกำลังเติมสต็อกและปรับปรุงระบบชั่วคราว กรุณากลับมาใหม่ในอีกสักครู่' },
  media: { mascot: '', meitu: '', xvip: '', xsvip: '' },
  slipApi: { provider: 'auto', apiKeyEnc: '', branchId: '' },
  notify: { discordWebhookEnc: '', telegramBotTokenEnc: '', telegramChatId: '' },
};

export async function getSettings(
  db: D1Database,
  preloaded?: { key: keyof Settings; value: string }[],
): Promise<Settings> {
  const results =
    preloaded ?? (await db.prepare('SELECT key, value FROM settings').all<{ key: keyof Settings; value: string }>()).results;
  const out = structuredClone(DEFAULTS);
  for (const r of results) {
    if (r.key in out) {
      try {
        const parsed = JSON.parse(r.value);
        if (r.key === 'guide') {
          const hasGuide = Array.isArray(parsed?.steps) && (parsed.steps.length > 0 || !!parsed?.appGuides);
          // ถ้าในฐานข้อมูลเป็นค่าว่างจากตอนสร้างตารางครั้งแรก ให้ใช้ขั้นตอนมาตรฐานที่พร้อมใช้งานแทน
          out.guide = {
            ...out.guide,
            ...(hasGuide ? { steps: parsed.steps, ...(typeof parsed.note === 'string' ? { note: parsed.note } : {}) } : {}),
            appGuides:
              parsed?.appGuides && typeof parsed.appGuides === 'object' && !Array.isArray(parsed.appGuides)
                ? parsed.appGuides
                : out.guide.appGuides,
          };
        } else if (r.key === 'deliveryFields' && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [appId, fields] of Object.entries(parsed as Record<string, any>)) {
            if (!fields || typeof fields !== 'object') continue;
            const base = out.deliveryFields[appId] ?? defaultAppDeliveryFields(appId);
            out.deliveryFields[appId] = {
              countryCode: fields.countryCode && typeof fields.countryCode === 'object' ? { ...base.countryCode!, ...fields.countryCode } : base.countryCode,
              phone: fields.phone && typeof fields.phone === 'object' ? { ...base.phone, ...fields.phone } : base.phone,
              password: fields.password && typeof fields.password === 'object' ? { ...base.password, ...fields.password } : base.password,
            };
          }
        } else {
          Object.assign(out[r.key], parsed);
        }
      } catch {}
    }
  }
  return out;
}

export function toPublic(s: Settings, mockSlips: boolean): PublicSettings {
  const media: Partial<Record<MediaSlot, string>> = {};
  for (const slot of MEDIA_SLOTS) {
    const k = s.media[slot];
    if (k) media[slot] = `/api/media/${slot}?v=${encodeURIComponent(k.slice(-16))}`;
  }
  return {
    payment: {
      bankName: s.payment.bankName,
      accountName: s.payment.accountName,
      accountNumber: s.payment.accountNumber,
      promptPay: s.payment.promptPay,
      hasQr: !!s.payment.qrKey,
    },
    guide: {
      steps: s.guide.steps,
      note: s.guide.note,
      appGuides: Object.fromEntries(
        Object.entries(s.guide.appGuides).map(([appId, guide]) => [
          appId,
          {
            title: guide.title,
            note: guide.note,
            steps: guide.steps,
            images: guide.images.map((image) => ({
              id: image.id,
              src: image.key
                ? `/api/guide-images/${encodeURIComponent(appId)}/${encodeURIComponent(image.id)}?v=${encodeURIComponent(image.key.slice(-12))}`
                : image.src || '',
              caption: image.caption,
            })),
          },
        ]),
      ),
    },
    deliveryFields: s.deliveryFields,
    contact: s.contact,
    store: s.store,
    media,
    mockSlips,
  };
}

/** ข้อมูลตั้งค่าสำหรับส่งให้หน้าหลังบ้าน (ซ่อนคีย์ลับที่เข้ารหัสไว้ทั้งหมด) */
export function toAdminSettings(s: Settings) {
  return {
    payment: s.payment,
    guide: s.guide,
    deliveryFields: s.deliveryFields,
    contact: s.contact,
    store: s.store,
    media: s.media,
    slipApi: {
      provider: s.slipApi.provider || 'auto',
      branchId: s.slipApi.branchId || '',
      hasApiKey: !!s.slipApi.apiKeyEnc,
    },
    notify: {
      telegramChatId: s.notify.telegramChatId || '',
      hasDiscord: !!s.notify.discordWebhookEnc,
      hasTelegram: !!s.notify.telegramBotTokenEnc,
    },
  };
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function saveSettings(db: D1Database, encKey: string, key: string, body: any, now: number) {
  const cur = await getSettings(db);
  let value: unknown;
  if (key === 'payment') {
    value = {
      ...cur.payment,
      bankName: str(body?.bankName, 80),
      accountName: str(body?.accountName, 120),
      accountNumber: str(body?.accountNumber, 30),
      promptPay: str(body?.promptPay, 30),
    };
  } else if (key === 'guide') {
    const steps = Array.isArray(body?.steps) ? body.steps.map((s: unknown) => str(s, 500)).filter(Boolean).slice(0, 30) : [];
    const appGuides = body?.replaceAppGuides === true ? {} : { ...cur.guide.appGuides };
    if (body?.appGuides && typeof body.appGuides === 'object' && !Array.isArray(body.appGuides)) {
      for (const [appId, appGuide] of Object.entries(body.appGuides as Record<string, any>).slice(0, 30)) {
        if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(appId) || !appGuide || typeof appGuide !== 'object') continue;
        const images = Array.isArray(appGuide.images)
          ? appGuide.images.slice(0, 20).flatMap((image: any) => {
              if (!image || typeof image !== 'object' || typeof image.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(image.id)) return [];
              const key = typeof image.key === 'string' && /^public\/guide-[a-z0-9_-]+-[a-zA-Z0-9_-]+\.(?:jpg|png|webp)$/.test(image.key) ? image.key : '';
              const src = typeof image.src === 'string' && image.src.startsWith('/guide/') && !image.src.includes('..') ? image.src.slice(0, 200) : '';
              if (!key && !src) return [];
              return [{ id: image.id, ...(key ? { key } : {}), ...(!key && src ? { src } : {}), caption: str(image.caption, 200) }];
            })
          : [];
        appGuides[appId] = {
          title: str(appGuide.title, 100) || appId,
          note: str(appGuide.note, 800),
          steps: Array.isArray(appGuide.steps) ? appGuide.steps.map((step: unknown) => str(step, 500)).filter(Boolean).slice(0, 30) : [],
          images,
        };
      }
    }
    value = { steps, note: str(body?.note, 500), appGuides };
  } else if (key === 'deliveryFields') {
    const submitted = body?.deliveryFields && typeof body.deliveryFields === 'object' && !Array.isArray(body.deliveryFields)
      ? body.deliveryFields as Record<string, any>
      : body as Record<string, any>;
    const deliveryFields: Settings['deliveryFields'] = { ...cur.deliveryFields };
    for (const [appId, fields] of Object.entries(submitted || {}).slice(0, 100)) {
      if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(appId) || !fields || typeof fields !== 'object') continue;
      const defaults = deliveryFields[appId] ?? defaultAppDeliveryFields(appId);
      const cleanField = (name: 'countryCode' | 'phone' | 'password') => {
        const fallback = defaults[name] ?? { enabled: false, label: 'รหัสประเทศ', link: false };
        const field = fields[name] && typeof fields[name] === 'object' ? fields[name] : null;
        if (!field) return fallback;
        return {
          enabled: field.enabled === true,
          label: str(field.label, 80) || fallback.label,
          link: field.link === true,
        };
      };
      deliveryFields[appId] = {
        countryCode: cleanField('countryCode'),
        phone: cleanField('phone'),
        password: cleanField('password'),
      };
    }
    value = deliveryFields;
  } else if (key === 'contact') {
    value = { line: str(body?.line, 40), x: str(body?.x, 40), fb: str(body?.fb, 80) };
  } else if (key === 'store') {
    value = {
      announcement: str(body?.announcement, 180),
      isOpen: body?.isOpen !== false,
      closedMessage: str(body?.closedMessage, 240) || DEFAULTS.store.closedMessage,
    };
  } else if (key === 'slipApi') {
    const validProviders = ['auto', 'manual', 'easyslip', 'slipok', 'thunder'];
    const provider = validProviders.includes(body?.provider) ? body.provider : 'auto';
    let apiKeyEnc = cur.slipApi.apiKeyEnc || '';
    if (body?.clearApiKey) apiKeyEnc = '';
    else if (typeof body?.apiKey === 'string' && body.apiKey.trim()) {
      apiKeyEnc = await encryptSecret(encKey, body.apiKey.trim());
    }
    const rawBranch = str(body?.branchId, 160);
    const branchId = provider === 'slipok' ? normalizeSlipOkBranchId(rawBranch) : str(rawBranch, 80);
    if (provider === 'slipok' && rawBranch && !branchId) {
      throw new HttpError(400, 'bad_branch', 'รูปแบบ Branch ID หรือ URL ของ SlipOK ไม่ถูกต้อง');
    }
    value = { provider, branchId, apiKeyEnc };
  } else if (key === 'notify') {
    let discordWebhookEnc = cur.notify.discordWebhookEnc || '';
    if (body?.clearDiscord) discordWebhookEnc = '';
    else if (typeof body?.discordWebhook === 'string' && body.discordWebhook.trim()) {
      const url = body.discordWebhook.trim();
      if (!isValidDiscordWebhook(url)) {
        throw new HttpError(400, 'bad_webhook', 'ลิงก์ Discord Webhook ต้องเป็น https://discord.com/api/webhooks/... เท่านั้น');
      }
      discordWebhookEnc = await encryptSecret(encKey, url);
    }
    let telegramBotTokenEnc = cur.notify.telegramBotTokenEnc || '';
    if (body?.clearTelegram) telegramBotTokenEnc = '';
    else if (typeof body?.telegramBotToken === 'string' && body.telegramBotToken.trim()) {
      const tok = body.telegramBotToken.trim();
      if (!isValidTelegramToken(tok)) {
        throw new HttpError(400, 'bad_telegram_token', 'รูปแบบ Telegram Bot Token ไม่ถูกต้อง');
      }
      telegramBotTokenEnc = await encryptSecret(encKey, tok);
    }
    const chatId = str(body?.telegramChatId, 60);
    if (chatId && !isValidTelegramChatId(chatId)) {
      throw new HttpError(400, 'bad_chat_id', 'Telegram Chat ID ต้องเป็นตัวเลขเท่านั้น');
    }
    value = {
      discordWebhookEnc,
      telegramBotTokenEnc,
      telegramChatId: chatId,
    };
  } else throw new HttpError(404, 'not_found', 'ไม่พบการตั้งค่า');

  await setRaw(db, key, value, now);
  return toAdminSettings(await getSettings(db));
}

export async function setRaw(db: D1Database, key: string, value: unknown, now: number) {
  await db
    .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = ?2, updated_at = ?3')
    .bind(key, JSON.stringify(value), now)
    .run();
}
