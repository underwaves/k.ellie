-- Essential store operations: เหตุผลการเคลมของลูกค้า + บันทึกประวัติการทำงานแอดมิน (Audit Logs)

ALTER TABLE claims ADD COLUMN customer_reason TEXT;

CREATE TABLE audit_logs (
  id          TEXT PRIMARY KEY,
  admin_email TEXT NOT NULL,
  action      TEXT NOT NULL,
  target      TEXT,
  detail      TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX audit_logs_created ON audit_logs(created_at DESC);
