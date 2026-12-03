import { decryptSecret } from './crypto';

export interface NotifyConfig {
  discordWebhookEnc?: string;
  telegramBotTokenEnc?: string;
  telegramChatId?: string;
}

const DISCORD_HOSTS = new Set(['discord.com', 'discordapp.com', 'canary.discord.com', 'ptb.discord.com']);

/** ตรวจ URL ของ Discord Webhook อย่างเข้มงวดเพื่อป้องกัน SSRF */
export function isValidDiscordWebhook(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && DISCORD_HOSTS.has(u.hostname) && /^\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(u.pathname);
  } catch {
    return false;
  }
}

export function isValidTelegramToken(raw: string): boolean {
  return /^\d+:[A-Za-z0-9_-]{20,}$/.test(raw);
}

export function isValidTelegramChatId(raw: string): boolean {
  return /^-?\d{4,20}$/.test(raw);
}

const NOTIFY_TIMEOUT_MS = 8_000;

/** ส่งแจ้งเตือนไปหาเจ้าของร้าน (Discord / Telegram) แบบไม่บล็อกคำขอลูกค้า */
export async function sendStoreAlert(encKey: string, cfg: NotifyConfig | undefined, message: string) {
  if (!cfg || !encKey) return;
  const tasks: Promise<unknown>[] = [];

  if (cfg.discordWebhookEnc) {
    tasks.push(
      (async () => {
        const url = await decryptSecret(encKey, cfg.discordWebhookEnc!);
        if (!isValidDiscordWebhook(url)) return;
        await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: message }),
          signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
        });
      })().catch(() => {}),
    );
  }

  if (cfg.telegramBotTokenEnc && cfg.telegramChatId && isValidTelegramChatId(cfg.telegramChatId)) {
    tasks.push(
      (async () => {
        const token = await decryptSecret(encKey, cfg.telegramBotTokenEnc!);
        if (!isValidTelegramToken(token)) return;
        await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: cfg.telegramChatId, text: message }),
          signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
        });
      })().catch(() => {}),
    );
  }

  await Promise.allSettled(tasks);
}

/** ทดสอบส่งข้อความแจ้งเตือนและคืนสถานะจริงให้หน้าตั้งค่าแอดมิน */
export async function testStoreAlert(encKey: string, cfg: NotifyConfig | undefined) {
  const sent: string[] = [];
  const errors: string[] = [];
  const text = '🔔 ทดสอบการแจ้งเตือนจากร้าน Svip By Ellie Lyn — เชื่อมต่อสำเร็จพร้อมใช้งานแล้วค่ะ';

  if (cfg?.discordWebhookEnc) {
    try {
      const url = await decryptSecret(encKey, cfg.discordWebhookEnc);
      if (!isValidDiscordWebhook(url)) throw new Error('ลิงก์ Discord Webhook ไม่ถูกต้อง');
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: text }),
        signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      sent.push('Discord');
    } catch (e: any) {
      errors.push(`Discord: ${e?.message || 'ส่งไม่สำเร็จ'}`);
    }
  }

  if (cfg?.telegramBotTokenEnc && cfg?.telegramChatId) {
    try {
      if (!isValidTelegramChatId(cfg.telegramChatId)) throw new Error('Chat ID ไม่ถูกต้อง');
      const token = await decryptSecret(encKey, cfg.telegramBotTokenEnc);
      if (!isValidTelegramToken(token)) throw new Error('Bot Token ไม่ถูกต้อง');
      const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: cfg.telegramChatId, text }),
        signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      sent.push('Telegram');
    } catch (e: any) {
      errors.push(`Telegram: ${e?.message || 'ส่งไม่สำเร็จ'}`);
    }
  }

  return { sent, errors };
}
