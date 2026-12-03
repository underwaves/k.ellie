-- ระบบจัดการแอปแบบไดนามิก: เพิ่ม แก้ไข ซ่อน/แสดง และตั้งค่าการ์ดรายแอปจากหลังบ้านได้ไม่จำกัด

CREATE TABLE IF NOT EXISTS apps (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  short_name  TEXT NOT NULL,
  tagline     TEXT NOT NULL DEFAULT '',
  badge       TEXT NOT NULL DEFAULT 'POPULAR',
  tier        TEXT NOT NULL DEFAULT 'VIP',
  tag_chip    TEXT NOT NULL DEFAULT '',
  card_tone   TEXT NOT NULL DEFAULT 'iceRose',
  description TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  login_guide TEXT NOT NULL DEFAULT '',
  icon_key    TEXT NOT NULL DEFAULT '',
  is_active   INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS apps_sort ON apps(is_active, sort_order, created_at);

INSERT OR IGNORE INTO apps (
  id, name, short_name, tagline, badge, tier, tag_chip, card_tone,
  description, note, login_guide, icon_key, is_active, sort_order, created_at, updated_at
) VALUES
  (
    'meitu',
    'Meitu SVIP',
    'Meitu SVIP',
    'Meitu Studio',
    'BEST SELLER',
    'SVIP',
    'MT • SVIP',
    'iceRose',
    'ปลดล็อกฟิลเตอร์ รีทัชผิวใส และเครื่องมือแต่งรูประดับโปรครบทุกชิ้น เลือกได้ตั้งแต่รายวันถึงรายปี',
    'แอปแต่งรูป Meitu ระดับ SVIP',
    '',
    '',
    1,
    1,
    0,
    0
  ),
  (
    'xsvip',
    '醒图 Xingtu SVIP',
    'Xingtu SVIP',
    'Xingtu All-Access',
    'ALL + AI',
    'SVIP',
    '醒图 • ALL+AI',
    'icePeriwinkle',
    'แอปแต่งรูปโทนเกาหลียอดฮิต ใช้งานได้ครบทั้งหมดรวมฟีเจอร์ AI (ไม่ใช่แอป Hypic)',
    'ใช้ได้ทั้งหมด (All) และไม่ใช่แอป Hypic',
    '',
    '',
    1,
    2,
    0,
    0
  ),
  (
    'xvip',
    '醒图 Xingtu VIP',
    'Xingtu VIP',
    'Xingtu Essential',
    'CLEAN TONE',
    'VIP',
    '醒图 • VIP',
    'iceMist',
    'สายคุมโทนแสงสีและปรับผิวละมุนแบบคลีนๆ ในราคาย่อมเยา (ไม่รวมฟีเจอร์ AI)',
    'ไม่มีฟีเจอร์ AI และไม่ใช่แอป Hypic',
    '',
    '',
    1,
    3,
    0,
    0
  );
