import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Env } from '../worker/env';
import { createApp } from '../worker/app';
import { encryptSecret, hashPassword } from '../worker/lib/crypto';
import type { SlipVerifier } from '../worker/lib/slip/verifier';

/** จำลอง D1Database ด้วย node:sqlite จริง พร้อมรัน migrations ทั้งหมดตามลำดับ */
export function createSqliteD1(): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  const dir = resolve(process.cwd(), 'migrations');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    raw.exec(readFileSync(resolve(dir, f), 'utf8'));
  }

  const norm = (v: unknown) => (v === undefined ? null : v);

  class Stmt {
    params: unknown[] = [];
    constructor(public query: string) {}
    bind(...args: unknown[]) {
      this.params = args.map(norm);
      return this;
    }
    execSync() {
      const s = raw.prepare(this.query);
      if (/^\s*(SELECT|WITH)/i.test(this.query) || /\bRETURNING\b/i.test(this.query)) {
        const rows = s.all(...(this.params as any[]));
        return { results: rows, success: true, meta: { changes: rows.length } };
      }
      const r = s.run(...(this.params as any[]));
      return { results: [], success: true, meta: { changes: Number(r.changes ?? 0) } };
    }
    async first<T = unknown>() {
      return (this.execSync().results[0] ?? null) as T | null;
    }
    async all<T = unknown>() {
      return this.execSync() as { results: T[]; success: boolean; meta: { changes: number } };
    }
    async run() {
      return this.execSync();
    }
  }

  const db = {
    prepare: (q: string) => new Stmt(q),
    async batch(stmts: Stmt[]) {
      raw.exec('BEGIN');
      try {
        const out = stmts.map((s) => s.execSync());
        raw.exec('COMMIT');
        return out;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  } as unknown as D1Database;

  return { db, raw };
}

export function createMemoryR2(): R2Bucket {
  const map = new Map<string, { bytes: Uint8Array; httpMetadata?: R2HTTPMetadata }>();
  return {
    async put(key: string, value: ArrayBuffer | Uint8Array | string, opts?: R2PutOptions) {
      const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value instanceof Uint8Array ? value : new Uint8Array(value);
      map.set(key, { bytes, httpMetadata: opts?.httpMetadata as R2HTTPMetadata });
      return null as any;
    },
    async get(key: string) {
      const v = map.get(key);
      if (!v) return null;
      return { body: v.bytes, httpMetadata: v.httpMetadata } as any;
    },
    async delete(key: string) {
      map.delete(key);
    },
  } as unknown as R2Bucket;
}

/** ไฟล์ PNG 1x1 ที่ถูกต้องสำหรับทดสอบอัปโหลด */
export function fakePng(seedByte = 1): File {
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, seedByte, 0x00, 0x01, 0x02]);
  return new File([bytes], `slip-${seedByte}.png`, { type: 'image/png' });
}

export async function setupTestEnv(verifier?: SlipVerifier) {
  const { db, raw } = createSqliteD1();
  const bucket = createMemoryR2();
  const encKey = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');

  let clock = 1_760_000_000_000;
  const now = () => clock;
  const advance = (ms: number) => {
    clock += ms;
  };

  // ตั้งบัญชีรับเงินตัวอย่างใน settings
  raw
    .prepare(`UPDATE settings SET value = ?, updated_at = ? WHERE key = 'payment'`)
    .run(JSON.stringify({ bankName: 'กสิกรไทย', accountName: 'ร้านทดสอบ', accountNumber: '123-4-56789-0', promptPay: '', qrKey: '' }), clock);

  // สร้างแอดมิน 1 คน
  const adminPwHash = await hashPassword('super-secret-admin-pw');
  raw
    .prepare(`INSERT INTO admins (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)`)
    .run('admin-1', 'admin@test.local', adminPwHash, clock);

  const env: Env = {
    DB: db,
    SLIPS: bucket,
    ACCOUNT_ENC_KEY: encKey,
    SLIP_PROVIDER: 'mock',
    ENVIRONMENT: 'development',
    RESERVE_MINUTES: '15',
    SLIP_RETENTION_DAYS: '30',
  };

  const app = createApp({
    now,
    verifier: verifier ? () => verifier : undefined,
  });

  const addAccount = async (packageId: string, phone: string, password: string) => {
    const enc = await encryptSecret(encKey, password);
    raw
      .prepare(`INSERT INTO accounts (id, package_id, phone, password_enc, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'available', ?, ?)`)
      .run(crypto.randomUUID(), packageId, phone, enc, clock, clock);
  };

  const req = async (path: string, init?: RequestInit) => await app.fetch(new Request('http://localhost' + path, init), env);
  const postJson = (path: string, data: unknown, headers?: Record<string, string>) =>
    req(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) });

  return { app, env, raw, now, advance, addAccount, req, postJson };
}
