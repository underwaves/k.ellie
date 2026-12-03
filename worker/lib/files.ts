import { HttpError } from '../env';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** ตรวจชนิดไฟล์จากไบต์จริง ไม่เชื่อนามสกุลหรือ content-type จากเบราว์เซอร์ */
export function sniffImage(b: Uint8Array): { type: string; ext: string } | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { type: 'image/png', ext: 'png' };
  if (
    b.length >= 12 &&
    String.fromCharCode(b[0], b[1], b[2], b[3]) === 'RIFF' &&
    String.fromCharCode(b[8], b[9], b[10], b[11]) === 'WEBP'
  )
    return { type: 'image/webp', ext: 'webp' };
  return null;
}

export async function readImage(file: unknown): Promise<{ bytes: Uint8Array; type: string; ext: string }> {
  if (!file || typeof file === 'string' || typeof (file as Blob).arrayBuffer !== 'function')
    throw new HttpError(400, 'no_file', 'กรุณาแนบรูปสลิป');
  const blob = file as Blob;
  if (blob.size > MAX_IMAGE_BYTES) throw new HttpError(413, 'too_large', 'ไฟล์ใหญ่เกิน 5 MB');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'too_large', 'ไฟล์ใหญ่เกิน 5 MB');
  const kind = sniffImage(bytes);
  if (!kind) throw new HttpError(415, 'bad_type', 'รองรับเฉพาะรูป JPG, PNG หรือ WEBP');
  return { bytes, ...kind };
}
