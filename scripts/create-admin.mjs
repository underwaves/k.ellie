// สร้างหรือเปลี่ยนรหัสผ่านแอดมิน
//   npm run admin:create            -> ฐานข้อมูลบนเครื่อง
//   npm run admin:create -- --remote -> ฐานข้อมูลบน Cloudflare
// รหัสผ่านพิมพ์ในเทอร์มินัล ไม่ผ่าน argument และไม่ถูกบันทึกเป็นข้อความธรรมดา
import { webcrypto as crypto, randomUUID } from 'node:crypto';
import { writeFileSync, unlinkSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import readline from 'node:readline';

const remote = process.argv.includes('--remote');

function ask(q, hidden = false) {
  return new Promise((res) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => rl.output.write(s.includes(q) ? s : '');
    rl.question(q, (a) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      res(a);
    });
  });
}

const email = (process.env.ADMIN_EMAIL || (await ask('อีเมลแอดมิน: '))).trim().toLowerCase();
const pw = process.env.ADMIN_PASSWORD || (await ask('รหัสผ่าน (อย่างน้อย 10 ตัว): ', true));
if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('อีเมลไม่ถูกต้อง');
if (pw.length < 10) throw new Error('รหัสผ่านต้องยาวอย่างน้อย 10 ตัวอักษร');

const iter = 100000;
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
const hash = `pbkdf2-sha256$${iter}$${Buffer.from(salt).toString('base64')}$${Buffer.from(bits).toString('base64')}`;

const q = (s) => `'${s.replace(/'/g, "''")}'`;
const sql = `INSERT INTO admins (id, email, password_hash, created_at) VALUES (${q(randomUUID())}, ${q(email)}, ${q(hash)}, ${Date.now()})
ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash;
DELETE FROM admin_sessions WHERE admin_id = (SELECT id FROM admins WHERE email = ${q(email)});`;

const dir = mkdtempSync(join(tmpdir(), 'ellie-'));
const file = join(dir, 'admin.sql');
writeFileSync(file, sql);
try {
  execSync(`npx wrangler d1 execute DB ${remote ? '--remote' : '--local'} --file "${file}" -y`, { stdio: 'inherit' });
  console.log(`พร้อมใช้งาน: ${email} (${remote ? 'Cloudflare' : 'เครื่องนี้'})`);
} finally {
  unlinkSync(file);
}
