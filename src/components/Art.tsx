import { useId } from 'react';
import { appOf, type AppDTO, type AppId, type MediaSlot } from '../../shared/catalog';
import { useApps, useMedia } from '../lib/media';

export type StickerName =
  | 'bear-hug'
  | 'bear-sleep'
  | 'bear-peek'
  | 'bear-heart'
  | 'bear-icecubes'
  | 'bear-teacup'
  | 'penguin-berry'
  | 'penguin-icecream-sleep'
  | 'snowglobe'
  | 'mittens'
  | 'penguin-peek'
  | 'ice-teacup'
  | 'ice-heart'
  | 'penguin-scarf'
  | 'penguin-cone'
  | 'penguin-fish'
  | 'penguin-icecubes'
  | 'penguin-pillow';

/** สติกเกอร์วาดมือสีพาสเทลประจำร้าน พร้อมเงาไดคัทนุ่มละมุน */
export function Sticker({
  name,
  size,
  alt = '',
  className = '',
  float = false,
}: {
  name: StickerName;
  size?: number;
  alt?: string;
  className?: string;
  float?: boolean;
}) {
  return (
    <img
      src={`/stickers/${name}.png`}
      alt={alt}
      aria-hidden={alt ? undefined : true}
      width={size}
      style={size ? { width: size, height: 'auto' } : undefined}
      className={'sticker' + (float ? ' stickerFloat' : '') + (className ? ' ' + className : '')}
      decoding="async"
      draggable={false}
    />
  );
}

export type EdgePos = 'tr' | 'tl' | 'br' | 'bl' | 'ledge-r' | 'ledge-l';

/** สติกเกอร์แปะตกแต่งขอบและมุมการ์ดสไตล์ Polco เกาหลี (ไม่รับคลิกเมาส์ ไม่กวนการกดปุ่ม) */
export function EdgeSticker({
  name,
  pos = 'tr',
  size = 46,
  hideMobile = false,
}: {
  name: StickerName;
  pos?: EdgePos;
  size?: number;
  hideMobile?: boolean;
}) {
  return (
    <img
      src={`/stickers/${name}.png`}
      alt=""
      aria-hidden="true"
      width={size}
      style={{ width: size, height: 'auto' }}
      className={`sticker edgeSticker edge-${pos}${hideMobile ? ' edgeDesktopOnly' : ''}`}
      decoding="async"
      loading="lazy"
      draggable={false}
    />
  );
}

export const DEFAULT_APP_ICON: Record<string, string> = {
  meitu: '/apps/meitu.png',
  xvip: '/apps/xingtu.png',
  xsvip: '/apps/xingtu.png',
};

function makeMonogram(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'APP';
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const a = [...words[0]][0] ?? '';
    const b = [...words[1]][0] ?? '';
    return (a + b).toUpperCase();
  }
  return [...trimmed].slice(0, 2).join('').toUpperCase();
}

/** ไอคอนแอปจริงประจำร้าน ทรง iOS Squircle พร้อมรองรับแอปใหม่และรูปที่อัปโหลดจากหลังบ้าน */
export function AppIcon({
  app,
  appMeta,
  iconUrlOverride,
  alt = '',
  className = '',
}: {
  app: AppId;
  appMeta?: Partial<AppDTO>;
  iconUrlOverride?: string | null;
  alt?: string;
  className?: string;
}) {
  const media = useMedia();
  const apps = useApps();
  const info = { ...appOf(app, apps), ...appMeta };
  const legacySrc = (media as Record<string, string | undefined>)[app];
  const src = iconUrlOverride || info.iconUrl || legacySrc || DEFAULT_APP_ICON[app] || null;

  if (src) {
    return (
      <img
        src={src}
        alt={alt}
        aria-hidden={alt ? undefined : true}
        className={'appRealIcon' + (className ? ' ' + className : '')}
        decoding="async"
        draggable={false}
      />
    );
  }

  return (
    <span
      className={`appMonogramTile ${info.tone || 'icePeriwinkle'}${className ? ' ' + className : ''}`}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
    >
      {makeMonogram(info.short || info.name || app)}
    </span>
  );
}

function defaultStickerFor(t: number, hide: boolean, app?: AppId): StickerName {
  if (hide) return 'bear-sleep';
  if (app === 'meitu') return 'bear-heart';
  if (app === 'xvip') return 'bear-teacup';
  if (app === 'xsvip') return 'bear-hug';
  if (t === 1) return 'bear-heart';
  if (t === 2) return 'bear-teacup';
  if (t === 3) return 'bear-icecubes';
  return 'bear-hug';
}

// มาสคอตประจำร้าน (ใช้ภาพวาดสติกเกอร์ชุดพิเศษเป็นค่าเริ่มต้น และยังรองรับการอัปโหลดรูปจากหลังบ้านมาแทนที่ได้ทุกจุด)
export function Bear({
  t = 0,
  hide = false,
  label = '',
  app,
}: {
  t?: number;
  hide?: boolean;
  label?: string;
  app?: AppId;
}) {
  const media = useMedia();
  const customSrc = (app && (media as Record<string, string | undefined>)[app as MediaSlot]) || media.mascot;
  if (customSrc) {
    return (
      <img
        className={'customMascot' + (hide ? ' hide' : '')}
        src={customSrc}
        alt={label}
        aria-hidden={label ? undefined : true}
        draggable={false}
      />
    );
  }
  const sticker = defaultStickerFor(t, hide, app);
  return (
    <img
      className={'bear stickerMascot' + (hide ? ' hide' : '')}
      src={`/stickers/${sticker}.png`}
      alt={label}
      aria-hidden={label ? undefined : true}
      decoding="async"
      draggable={false}
    />
  );
}

/** แพน้ำแข็งสามมิติพร้อมเงาสะท้อนผิวน้ำขั้วโลก */
export function Floe() {
  const uid = useId().replace(/:/g, '');
  return (
    <svg className="floe" viewBox="0 0 440 104" aria-hidden="true">
      <defs>
        <linearGradient id={`floeTop-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#e3f2ff" />
        </linearGradient>
        <linearGradient id={`floeSide-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#b8daf8" />
          <stop offset="55%" stopColor="#8ec1ee" />
          <stop offset="100%" stopColor="#6ea6de" />
        </linearGradient>
      </defs>
      <ellipse cx="220" cy="68" rx="208" ry="30" fill="var(--a1)" opacity=".28" />
      <ellipse cx="220" cy="76" rx="172" ry="18" fill="none" stroke="var(--a1)" strokeWidth="1.6" strokeDasharray="14 10" opacity=".45" />
      <path
        d="M36 44l56-18 128-9 124 10 58 21-20 31-106 16-148-4-74-19z"
        fill={`url(#floeSide-${uid})`}
      />
      <path
        d="M36 44l56-18 128-9 124 10 58 21-64 16-128 9-122-9z"
        fill={`url(#floeTop-${uid})`}
        stroke="#ffffff"
        strokeWidth="1.5"
      />
      <path d="M136 63l22 25M286 62l-16 29" stroke="#d8eeff" strokeWidth="1.6" opacity=".65" />
    </svg>
  );
}

/** กองหิมะและแท่งน้ำแข็งย้อยคลุมซุ้มโค้งบอร์ดราคา */
export function Cap() {
  const uid = useId().replace(/:/g, '');
  return (
    <svg className="cap" viewBox="0 0 260 66" aria-hidden="true">
      <defs>
        <linearGradient id={`snowShade-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#eef6ff" />
          <stop offset="100%" stopColor="#bfd9f7" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#snowShade-${uid})`}
        d="M10 40C24 12 76 1 130 1s106 11 120 39c-7 5-12 2-16 2v13c0 7-10 7-10 0V38c-9-4-14 3-25 0-11-3-16 2-25 1v8c0 6-9 6-9 0v-9c-18-5-25 4-42-1-13-3-19 5-32 2v18c0 7-11 7-11 0V39c-12-3-15 7-26 5-6 0-12-1-24-4z"
      />
      <path
        fill="#ffffff"
        d="M14 33C30 9 78 1 130 1s100 8 116 32c-22 6-34-8-58-4-20 3-32-7-58-4s-36 11-58 7-32 6-58 1z"
      />
    </svg>
  );
}

/** เกล็ดหิมะเรขาคณิตประดับหัวการ์ด */
export function CrystalFlake({ size = 34 }: { size?: number }) {
  return (
    <svg className="crystal" width={size} height={size} viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <g>
        <line x1="24" y1="4" x2="24" y2="44" />
        <path d="M19 9l5 5 5-5M19 39l5-5 5 5" />
      </g>
      <g transform="rotate(60 24 24)">
        <line x1="24" y1="4" x2="24" y2="44" />
        <path d="M19 9l5 5 5-5M19 39l5-5 5 5" />
      </g>
      <g transform="rotate(120 24 24)">
        <line x1="24" y1="4" x2="24" y2="44" />
        <path d="M19 9l5 5 5-5M19 39l5-5 5 5" />
      </g>
      <circle cx="24" cy="24" r="3.2" fill="currentColor" stroke="none" opacity=".35" />
    </svg>
  );
}

/** โบว์ริบบิ้นสีแดงประดับมุมการ์ดกฎของร้าน */
export function RibbonBow({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path d="M19 26l-8 17 8-3 4 5 4-17zM29 26l8 17-8-3-4 5-4-17z" fill="#a81f35" />
      <path d="M24 23C15 9 2 12 6 25c3 9 13 5 18-2 5 7 15 11 18 2 4-13-9-16-18-2z" fill="#e0384d" stroke="#8f182a" strokeWidth="1.6" />
      <circle cx="24" cy="23" r="4.8" fill="#b51f34" stroke="#8f182a" strokeWidth="1.4" />
    </svg>
  );
}

/** เส้นคั่นแนวมินิมอลเกาหลี พร้อมประกายดาว 4 แฉกตรงกลาง */
export function AtelierRule() {
  return (
    <div className="atelierRule" aria-hidden="true">
      <i />
      <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
        <path d="M8 0l1.9 6.1L16 8l-6.1 1.9L8 16l-1.9-6.1L0 8l6.1-1.9L8 0z" />
      </svg>
      <i />
    </div>
  );
}

/** กรอบเส้นบางด้านในสไตล์การ์ดสตูดิโอเกาหลี (ไม่รก โปร่ง สบายตา) */
export function CornerFiligree() {
  return (
    <div className="heroFrame" aria-hidden="true">
      <span className="cf tl" />
      <span className="cf tr" />
      <span className="cf bl" />
      <span className="cf br" />
    </div>
  );
}

export function Logo() {
  const media = useMedia();
  if (media.mascot) {
    return (
      <span className="logoBadge hasImg">
        <img src={media.mascot} alt="" aria-hidden="true" draggable={false} />
      </span>
    );
  }
  return (
    <span className="logoBadge">
      <img src="/stickers/bear-hug.png" alt="" aria-hidden="true" className="logoSticker" draggable={false} />
    </span>
  );
}
