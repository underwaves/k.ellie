-- Full-option upgrades: คูปองส่วนลด, รีวิวลูกค้าจริง, และคอลัมน์ส่วนลดในออเดอร์

ALTER TABLE orders ADD COLUMN coupon_code TEXT;
ALTER TABLE orders ADD COLUMN discount_thb INTEGER NOT NULL DEFAULT 0;

CREATE TABLE coupons (
  code         TEXT PRIMARY KEY,
  type         TEXT NOT NULL CHECK (type IN ('fixed','percent')),
  value        INTEGER NOT NULL CHECK (value > 0),
  min_order    INTEGER NOT NULL DEFAULT 0,
  max_uses     INTEGER NOT NULL DEFAULT 100 CHECK (max_uses > 0),
  used_count   INTEGER NOT NULL DEFAULT 0,
  expires_at   INTEGER,
  is_active    INTEGER NOT NULL DEFAULT 1,
  created_at   INTEGER NOT NULL
);

CREATE TABLE reviews (
  id             TEXT PRIMARY KEY,
  order_id       TEXT NOT NULL UNIQUE REFERENCES orders(id),
  customer_name  TEXT NOT NULL,
  rating         INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment        TEXT NOT NULL,
  package_label  TEXT NOT NULL,
  is_visible     INTEGER NOT NULL DEFAULT 1,
  created_at     INTEGER NOT NULL
);
CREATE INDEX reviews_visible ON reviews(is_visible, created_at DESC);
