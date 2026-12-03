-- Svip By Ellie Lyn: โครงสร้างฐานข้อมูล (Cloudflare D1 / SQLite)
-- เวลาทั้งหมดเก็บเป็น epoch milliseconds (INTEGER) ตามเวลาเซิร์ฟเวอร์

CREATE TABLE packages (
  id          TEXT PRIMARY KEY,              -- เช่น meitu-30
  app_id      TEXT NOT NULL,                 -- meitu | xvip | xsvip
  days        INTEGER NOT NULL CHECK (days > 0),
  price_thb   INTEGER NOT NULL CHECK (price_thb > 0),
  is_active   INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE accounts (
  id              TEXT PRIMARY KEY,
  package_id      TEXT NOT NULL REFERENCES packages(id),
  phone           TEXT NOT NULL,
  password_enc    TEXT NOT NULL,             -- AES-256-GCM: base64(iv || ciphertext+tag)
  status          TEXT NOT NULL DEFAULT 'available'
                  CHECK (status IN ('available','reserved','sold','disabled')),
  order_id        TEXT,                      -- ออเดอร์ที่จองหรือซื้อบัญชีนี้
  reserved_until  INTEGER,
  sold_at         INTEGER,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);
CREATE INDEX accounts_pick ON accounts(package_id, status, reserved_until);
-- หนึ่งออเดอร์ถือได้ไม่เกินหนึ่งบัญชี
CREATE UNIQUE INDEX accounts_one_per_order ON accounts(order_id)
  WHERE order_id IS NOT NULL AND status IN ('reserved','sold');

CREATE TABLE orders (
  id                 TEXT PRIMARY KEY,
  code               TEXT NOT NULL UNIQUE,   -- เลขที่แสดงผล เช่น EL-7K3QX9
  access_token       TEXT NOT NULL UNIQUE,   -- โทเคนสุ่ม 256 บิต ใช้เปิดหน้าออเดอร์
  package_id         TEXT NOT NULL REFERENCES packages(id),
  app_id             TEXT NOT NULL,
  days               INTEGER NOT NULL,
  price_thb          INTEGER NOT NULL,       -- ราคา ณ เวลาสร้าง อ่านจากฐานข้อมูล
  customer_line      TEXT NOT NULL,
  rules_accepted_at  INTEGER NOT NULL,
  status             TEXT NOT NULL DEFAULT 'pending_payment'
                     CHECK (status IN ('pending_payment','delivered','manual_review','claim_open','claim_closed','rejected','cancelled')),
  review_reason      TEXT,
  account_id         TEXT REFERENCES accounts(id),
  reserved_until     INTEGER NOT NULL,
  delivered_at       INTEGER,
  claim_deadline_at  INTEGER,
  revealed_at        INTEGER,
  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL
);
CREATE INDEX orders_created ON orders(created_at DESC);
CREATE INDEX orders_status ON orders(status);

CREATE TABLE slips (
  id               TEXT PRIMARY KEY,
  order_id         TEXT NOT NULL REFERENCES orders(id),
  trans_ref        TEXT,                     -- เลขอ้างอิงจากผู้ให้บริการตรวจสลิป
  amount_thb       REAL,
  receiver         TEXT,
  transferred_at   INTEGER,
  storage_key      TEXT,                     -- คีย์ไฟล์ใน R2 (bucket ส่วนตัว)
  content_type     TEXT,
  status           TEXT NOT NULL CHECK (status IN ('passed','rejected','manual_review')),
  reason           TEXT,
  provider         TEXT NOT NULL,
  raw              TEXT,
  delete_after     INTEGER NOT NULL,         -- วันลบไฟล์สลิป
  deleted_at       INTEGER,
  created_at       INTEGER NOT NULL
);
CREATE INDEX slips_order ON slips(order_id);
CREATE INDEX slips_cleanup ON slips(delete_after) WHERE deleted_at IS NULL;
-- กันใช้สลิปซ้ำ แม้ส่งพร้อมกันหลายคำขอ
CREATE UNIQUE INDEX slips_trans_ref_once ON slips(trans_ref)
  WHERE trans_ref IS NOT NULL AND status IN ('passed','manual_review');
-- หนึ่งออเดอร์มีสลิปที่ผ่านได้ใบเดียว
CREATE UNIQUE INDEX slips_one_pass_per_order ON slips(order_id) WHERE status = 'passed';

CREATE TABLE claims (
  id           TEXT PRIMARY KEY,
  order_id     TEXT NOT NULL UNIQUE REFERENCES orders(id),
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  admin_note   TEXT,
  created_at   INTEGER NOT NULL,
  closed_at    INTEGER,
  closed_by    TEXT
);

CREATE TABLE admins (
  id             TEXT PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,              -- pbkdf2-sha256$iterations$salt$hash
  created_at     INTEGER NOT NULL
);

CREATE TABLE admin_sessions (
  token_hash  TEXT PRIMARY KEY,              -- เก็บเฉพาะ SHA-256 ของโทเคน
  admin_id    TEXT NOT NULL REFERENCES admins(id),
  expires_at  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE TABLE settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,                 -- JSON
  updated_at  INTEGER NOT NULL
);

CREATE TABLE rate_limits (
  key        TEXT NOT NULL,
  window     INTEGER NOT NULL,
  count      INTEGER NOT NULL,
  PRIMARY KEY (key, window)
);

-- แพ็กเกจและราคาเริ่มต้นตามเอกสารร้าน (แก้ราคาได้ในหลังบ้าน)
INSERT INTO packages (id, app_id, days, price_thb, sort_order, updated_at) VALUES
 ('meitu-1','meitu',1,10,1,0),('meitu-3','meitu',3,20,2,0),('meitu-5','meitu',5,25,3,0),
 ('meitu-14','meitu',14,40,4,0),('meitu-30','meitu',30,60,5,0),('meitu-365','meitu',365,350,6,0),
 ('xvip-1','xvip',1,20,11,0),('xvip-30','xvip',30,60,12,0),
 ('xsvip-1','xsvip',1,30,21,0),('xsvip-7','xsvip',7,50,22,0),('xsvip-30','xsvip',30,90,23,0);

-- ค่าตั้งต้นของร้าน: ยังไม่มีข้อมูลบัญชีรับเงินจริง ให้เจ้าของร้านตั้งในหลังบ้าน
INSERT INTO settings (key, value, updated_at) VALUES
 ('payment', '{"bankName":"","accountName":"","accountNumber":"","promptPay":"","qrKey":""}', 0),
 ('guide', '{"steps":[],"note":"รอขั้นตอนจริงจากร้าน"}', 0),
 ('contact', '{"line":"@399ucvyg","x":"Kazjoch1","fb":"Ellie Lyn"}', 0);
