// ใส่ข้อมูลสมมติสำหรับทดลองบนเครื่องเท่านั้น (บัญชี DEMO และบัญชีรับเงินปลอม)
import { readFileSync, writeFileSync, unlinkSync, mkdtempSync } from 'node:fs';
import { webcrypto as crypto, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execSync } from 'node:child_process';

if (process.argv.includes('--remote')) throw new Error('ห้ามใส่ข้อมูลสมมติลงฐานข้อมูลจริง');
const vars = Object.fromEntries(
  readFileSync('.dev.vars', 'utf8').split(/\r?\n/).filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
);
const key = await crypto.subtle.importKey('raw', Buffer.from(vars.ACCOUNT_ENC_KEY, 'base64'), 'AES-GCM', false, ['encrypt']);
async function enc(s) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(s)));
  return 'v1:' + Buffer.concat([iv, ct]).toString('base64');
}

const packs = ['meitu-1', 'meitu-3', 'meitu-5', 'meitu-30', 'meitu-365', 'xvip-1', 'xvip-30', 'xsvip-1', 'xsvip-7', 'xsvip-30']; // meitu-14 ปล่อยหมดไว้ทดสอบ
const now = Date.now();
let n = 1;
const rows = [];
for (const [i, p] of packs.entries()) {
  for (let j = 0; j < 2 + (i % 3); j++, n++) {
    rows.push(`('${randomUUID()}','${p}','000-000-${String(n).padStart(4, '0')}','${await enc('DEMO-' + (4096 + n * 977).toString(36).toUpperCase())}','available',${now + n},${now})`);
  }
}
const sql = `INSERT INTO accounts (id, package_id, phone, password_enc, status, created_at, updated_at) VALUES\n${rows.join(',\n')};
UPDATE settings SET value = '{"bankName":"ธนาคารตัวอย่าง","accountName":"ร้านตัวอย่าง (ข้อมูลสมมติ)","accountNumber":"000-0-00000-0","promptPay":"","qrKey":""}', updated_at = ${now} WHERE key = 'payment';`;
const dir = mkdtempSync(join(tmpdir(), 'ellie-'));
const file = join(dir, 'seed.sql');
writeFileSync(file, sql);
try {
  execSync(`npx wrangler d1 execute DB --local --file "${file}" -y`, { stdio: 'inherit' });
  console.log(`เพิ่มบัญชีสมมติ ${rows.length} บัญชี`);
} finally {
  unlinkSync(file);
}
