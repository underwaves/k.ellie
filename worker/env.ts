export interface Env {
  DB: D1Database;
  SLIPS: R2Bucket;
  ASSETS?: Fetcher;
  /** base64 ของคีย์ 32 ไบต์ สำหรับเข้ารหัสรหัสผ่านบัญชี (ตั้งเป็น secret) */
  ACCOUNT_ENC_KEY: string;
  /** mock | easyslip */
  SLIP_PROVIDER: string;
  SLIP_API_KEY?: string;
  SLIP_API_URL?: string;
  /** development | production */
  ENVIRONMENT: string;
  RESERVE_MINUTES?: string;
  SLIP_RETENTION_DAYS?: string;
}

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}
