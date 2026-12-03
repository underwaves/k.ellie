// สร้าง Payload มาตรฐาน EMVCo PromptPay (ธนาคารแห่งประเทศไทย) พร้อม CRC-16/CCITT-FALSE
function f(id: string, val: string): string {
  return id + String(val.length).padStart(2, '0') + val;
}

function crc16(data: string): string {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function buildPromptPayPayload(rawTarget: string, amount?: number): string | null {
  const digits = rawTarget.replace(/\D/g, '');
  let targetField = '';
  if (digits.length === 10 && digits.startsWith('0')) {
    // เบอร์มือถือ 10 หลัก -> 0066 + 9 หลักท้าย
    targetField = f('01', '0066' + digits.slice(1));
  } else if (digits.length === 13) {
    // เลขประจำตัวประชาชน / นิติบุคคล 13 หลัก
    targetField = f('02', digits);
  } else if (digits.length === 15) {
    // e-Wallet ID 15 หลัก
    targetField = f('03', digits);
  } else {
    return null;
  }

  const merchantInfo = f('00', 'A000000677010111') + targetField;
  const hasAmount = typeof amount === 'number' && Number.isFinite(amount) && amount > 0;
  const body =
    f('00', '01') +
    f('01', hasAmount ? '12' : '11') +
    f('29', merchantInfo) +
    f('53', '764') +
    (hasAmount ? f('54', amount.toFixed(2)) : '') +
    f('58', 'TH') +
    '6304';

  return body + crc16(body);
}
