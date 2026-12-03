import type { AppDTO, CardTone, PackageDTO } from '../../shared/catalog';
import { useApps } from '../lib/media';
import { dur, still } from '../lib/ui';
import { AppIcon, AtelierRule, EdgeSticker, Sticker, type StickerName } from './Art';
import { NavIcon } from './Icons';

const FALLBACK_DAYS: Record<string, [number, number][]> = {
  meitu: [
    [1, 10],
    [3, 20],
    [5, 25],
    [14, 40],
    [30, 60],
    [365, 350],
  ],
  xvip: [
    [1, 20],
    [30, 60],
  ],
  xsvip: [
    [1, 30],
    [7, 50],
    [30, 90],
  ],
};

const CORNER_ROTATION: StickerName[] = ['ice-heart', 'snowglobe', 'mittens', 'bear-peek', 'bear-teacup', 'ice-teacup'];

export function tierChipTone(tone: CardTone, tier: string): string {
  const up = tier.toUpperCase();
  if (tone === 'iceRose') return 'rose';
  if (tone === 'iceMist' || up === 'VIP') return 'mint';
  return 'iris';
}

export function StudioAppEmblem({
  app,
  iconUrlOverride,
}: {
  app: Pick<AppDTO, 'id' | 'name' | 'short' | 'tier' | 'tagChip' | 'tone' | 'iconUrl'>;
  iconUrlOverride?: string | null;
}) {
  const chipTone = tierChipTone(app.tone || 'icePeriwinkle', app.tier || 'VIP');
  const tagText = app.tagChip || `${app.short} • ${app.tier || 'VIP'}`;
  return (
    <div className="lookStickerStage">
      <div className="lookAppTile">
        <AppIcon app={app.id} appMeta={app} iconUrlOverride={iconUrlOverride} alt={app.name} className="lookAppIconImg" />
        {app.tier && <span className={`lookTierChip ${chipTone}`}>{app.tier}</span>}
      </div>
      <span className="lookMiniTag">{tagText}</span>
    </div>
  );
}

/** โชว์เคสแอปทั้งหมดสไตล์ Soft Luxury / Korean Minimal บนหน้าแรก (รองรับแอปที่เพิ่มจากหลังบ้านอัตโนมัติ) */
export function HeroShowcase({ pkgs }: { pkgs: PackageDTO[] }) {
  const apps = useApps().filter((a) => a.active);

  const onTiltMove = (e: React.PointerEvent<HTMLAnchorElement>) => {
    if (still || e.pointerType !== 'mouse') return;
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    el.style.setProperty('--rx', `${((0.5 - py) * 7.5).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${((px - 0.5) * 7.5).toFixed(2)}deg`);
  };

  const onTiltLeave = (e: React.PointerEvent<HTMLAnchorElement>) => {
    const el = e.currentTarget;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
  };

  return (
    <section className="lookSection">
      <div className="sectionHead">
        <Sticker name="bear-peek" size={68} />
        <span className="kicker">Curated Collection</span>
        <h2>เลือกแอปพรีเมียมที่ต้องการ</h2>
        <AtelierRule />
        <p className="lead">กดเลือกดูแพ็กเกจและหยิบใส่ตะกร้าได้ตามจำนวนวันที่ต้องการ</p>
      </div>

      <div className="lookGrid">
        {apps.map((item, idx) => {
          const appPacks = pkgs.filter((p) => p.appId === item.id).sort((a, b) => a.days - b.days);
          const fallback = FALLBACK_DAYS[item.id] ?? [];
          const durations = appPacks.length ? appPacks.map((p) => p.days) : fallback.map((x) => x[0]);
          const minPrice = appPacks.length ? Math.min(...appPacks.map((p) => p.price)) : fallback[0]?.[1] ?? null;
          const avail = appPacks.reduce((s, p) => s + p.available, 0);
          const cornerSticker = CORNER_ROTATION[idx % CORNER_ROTATION.length];

          return (
            <a
              href={`/shop?app=${encodeURIComponent(item.id)}`}
              className={`lookCard rv ${item.tone || 'icePeriwinkle'}`}
              key={item.id}
              onPointerMove={onTiltMove}
              onPointerLeave={onTiltLeave}
            >
              <EdgeSticker name={cornerSticker} pos="tr" size={44} />
              <div className="lookVisual">
                <div className="lookRings" aria-hidden="true">
                  <i />
                  <i />
                  <b className="passGhost" />
                </div>
                {item.badge && <span className="lookBadge">{item.badge}</span>}
                <span className="lookSpark" aria-hidden="true">✦</span>
                <StudioAppEmblem app={item} />
                {item.tagline && <span className="lookEn">{item.tagline}</span>}
              </div>

              <div className="lookBody">
                <div className="lookTitleRow">
                  <h3>{item.name}</h3>
                  {appPacks.length > 0 && (
                    <span className={'pill ' + (avail > 0 ? 'ok' : 'bad')}>
                      {avail > 0 ? `ว่าง ${avail}` : 'หมดชั่วคราว'}
                    </span>
                  )}
                </div>
                <p>{item.description || item.note || 'แพ็กเกจพรีเมียมพร้อมส่งรหัสอัตโนมัติตลอด 24 ชั่วโมง'}</p>
                {durations.length > 0 && (
                  <div className="lookDurations">
                    {durations.map((d) => (
                      <span key={d}>{dur(d)}</span>
                    ))}
                  </div>
                )}
              </div>

              <div className="lookFoot">
                <div>
                  <small>{minPrice !== null ? 'เริ่มต้นเพียง' : 'แพ็กเกจพรีเมียม'}</small>
                  <b>{minPrice !== null ? `${minPrice} บาท` : 'ดูรายละเอียด'}</b>
                </div>
                <span className="lookGo">
                  เลือกแพ็กเกจ <NavIcon name="arrow" />
                </span>
              </div>
            </a>
          );
        })}
      </div>
    </section>
  );
}
