-- เพิ่มช่องรหัสประเทศ (เช่น +852) แยกจากเบอร์โทร เพื่อความสะดวกในการกรอกและคัดลอกเข้าแอป Meitu
ALTER TABLE accounts ADD COLUMN country_code TEXT NOT NULL DEFAULT '';

-- แยกรหัสประเทศอัตโนมัติสำหรับบัญชีเดิมที่กรอกติดกันคั่นด้วยช่องว่าง เช่น "+852 60791106"
UPDATE accounts
SET country_code = SUBSTR(TRIM(phone), 1, INSTR(TRIM(phone), ' ') - 1),
    phone = LTRIM(SUBSTR(TRIM(phone), INSTR(TRIM(phone), ' ') + 1))
WHERE country_code = ''
  AND TRIM(phone) GLOB '+[0-9]* *';
