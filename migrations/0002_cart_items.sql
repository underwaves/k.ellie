-- รองรับการสั่งซื้อหลายรายการในออเดอร์เดียว (ตะกร้าสินค้า)
DROP INDEX IF EXISTS accounts_one_per_order;

ALTER TABLE orders ADD COLUMN items_json TEXT;
