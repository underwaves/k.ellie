// เตรียมเครื่องสำหรับพัฒนา: สร้าง .dev.vars พร้อมคีย์สุ่ม แล้วสร้างตารางในฐานข้อมูลจำลองบนเครื่อง
import { existsSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { execSync } from 'node:child_process';

if (!existsSync('.dev.vars')) {
  writeFileSync(
    '.dev.vars',
    `ENVIRONMENT=development\nSLIP_PROVIDER=mock\nACCOUNT_ENC_KEY=${randomBytes(32).toString('base64')}\n`,
  );
  console.log('สร้าง .dev.vars พร้อมคีย์สุ่มแล้ว');
} else console.log('.dev.vars มีอยู่แล้ว ข้าม');

execSync('npx wrangler d1 migrations apply DB --local', { stdio: 'inherit' });
