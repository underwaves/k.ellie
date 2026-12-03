import { useEffect, useState } from 'react';
import { RULES, type PublicSettings } from '../../shared/catalog';
import { CrystalFlake, EdgeSticker, Sticker } from '../components/Art';

export function GuidePage({ settings }: { settings: PublicSettings | null }) {
  const steps = settings?.guide.steps ?? [];
  const note = settings?.guide.note ?? '';
  const appGuides = Object.entries(settings?.guide.appGuides ?? {});
  const [activeApp, setActiveApp] = useState('');
  const currentGuide = appGuides.find(([id]) => id === activeApp)?.[1] ?? appGuides[0]?.[1];

  useEffect(() => {
    if (appGuides.length && !appGuides.some(([id]) => id === activeApp)) setActiveApp(appGuides[0][0]);
  }, [activeApp, appGuides]);
  return (
    <>
      <div className="intro">
        <Sticker name="bear-hug" size={68} float />
        <span className="eyebrow">
          <CrystalFlake size={18} />
          คู่มือการเข้าใช้งานและข้อตกลง
        </span>
        <h1>วิธีใช้และกฎของร้าน</h1>
        <p className="lead">ทำตามขั้นตอนง่ายๆ ด้านล่าง หากติดปัญหาสามารถทักสอบถามร้านได้ตลอด</p>
      </div>
      <section className="panel">
        <EdgeSticker name="bear-peek" pos="tr" size={54} />
        <div className="secHead">
          <Sticker name="bear-teacup" size={42} />
          <h2>วิธีสั่งซื้อ ชำระเงิน และแนบสลิปให้รับรหัสทันที</h2>
        </div>
        <ol className="rules">
          <li>
            เข้าเมนู <b>เลือกซื้อสินค้า</b> กดปุ่ม <b>+ ใส่ตะกร้า</b> เลือกแอปและจำนวนวันที่ต้องการ (สั่งรวมหลายรายการในครั้งเดียวได้) แล้วกดไปหน้าชำระเงิน
          </li>
          <li>
            กรอก <b>ชื่อ LINE</b> และติ๊กยอมรับกฎของร้าน ระบบจะล็อกจองบัญชีไว้ให้ 15 นาที
          </li>
          <li>
            กด <b>บันทึกรูป QR</b> เพื่อนำไปสแกนจ่ายในแอปธนาคาร (QR ล็อกยอดเงินตรงตามออเดอร์ให้อัตโนมัติ) หรือโอนตามเลขบัญชีให้ตรงยอดสุทธิพอดี
          </li>
          <li>
            แนบ <b>รูปสลิปโอนเงินต้นฉบับที่มี QR Code มุมขวาล่างชัดเจน</b> (ไม่ครอปตัด QR และไม่แต่งภาพ) ระบบจะตรวจสลิปอัตโนมัติและเปิดตู้เซฟให้ปัดน้ำแข็งรับเบอร์+รหัสทันที
          </li>
          <li>
            <i>หมายเหตุธนาคารกรุงเทพ / ไทยพาณิชย์บางช่วงเวลา:</i> หากเพิ่งโอนเสร็จในวินาทีแรกแล้วระบบแจ้งให้รอธนาคารอัปเดต ให้รอประมาณ 1–3 นาทีแล้วกดส่งรูปสลิปใบเดิมอีกครั้งได้เลยค่ะ
          </li>
        </ol>
      </section>
      <section className="panel">
        <EdgeSticker name="ice-heart" pos="br" size={42} hideMobile />
        <div className="secHead">
          <Sticker name="bear-heart" size={42} />
          <h2>วิธีเข้าใช้งานแต่ละแอป</h2>
        </div>
        {steps.length ? (
          <>
            {note && <p className="guideNote">{note}</p>}
            <ol className="rules">
              {steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </>
        ) : (
          note && <p className="guideNote">{note}</p>
        )}
        {appGuides.length > 0 && currentGuide && (
          <div className="appGuide">
            <div className="guideAppTabs" role="tablist" aria-label="เลือกแอปที่ต้องการดูคู่มือ">
              {appGuides.map(([id, guide]) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={id === activeApp}
                  className={'btn sm ' + (id === activeApp ? '' : 'ghost')}
                  key={id}
                  onClick={() => setActiveApp(id)}
                >
                  {guide.title}
                </button>
              ))}
            </div>
            <div className="guideAppIntro">
              <h3>{currentGuide.title}</h3>
              {currentGuide.note && <p>{currentGuide.note}</p>}
            </div>
            {currentGuide.steps.length > 0 && (
              <ol className="rules">
                {currentGuide.steps.map((step, i) => <li key={i}>{step}</li>)}
              </ol>
            )}
            <div className="guideImages">
              {currentGuide.images.map((image) => (
                <figure className="guideImage" key={image.id}>
                  <img src={image.src} alt={`${currentGuide.title} — ${image.caption || 'วิธีเข้าสู่ระบบ'}`} loading="lazy" />
                  {image.caption && <figcaption>{image.caption}</figcaption>}
                </figure>
              ))}
            </div>
          </div>
        )}
      </section>
      <section className="panel">
        <EdgeSticker name="penguin-scarf" pos="tr" size={50} />
        <div className="secHead">
          <Sticker name="mittens" size={38} />
          <h2>กฎของร้าน</h2>
        </div>
        <ol className="rules">
          {RULES.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ol>
      </section>
      <section className="panel">
        <EdgeSticker name="bear-sleep" pos="br" size={54} hideMobile />
        <div className="secHead">
          <Sticker name="bear-icecubes" size={44} />
          <h2>คำถามที่พบบ่อย (FAQ)</h2>
        </div>
        <div className="faqList">
          <details className="faqItem">
            <summary>醒图 (Xingtu) ต่างจาก Hypic ยังไง ใช้ด้วยกันได้ไหม?</summary>
            <p>
              ใช้ด้วยกันไม่ได้ค่ะ บัญชีของร้านใช้กับแอปเวอร์ชันจีน <b>醒图 (Xingtu)</b> เท่านั้น (ไม่ใช่แอป Hypic ในสโตร์ไทย)
              สำหรับ iOS ให้สลับเป็น Apple ID จีนเพื่อโหลด 醒图 และสำหรับ Android โหลดจากเว็บไซต์ทางการของ 醒图 ค่ะ
            </p>
          </details>
          <details className="faqItem">
            <summary>โอนเงินแล้วจะได้รหัสเลยไหม หรือต้องรอแอดมิน?</summary>
            <p>
              ระบบตรวจสลิปและส่งรหัสอัตโนมัติทันทีตลอด 24 ชั่วโมงค่ะ หลังแนบสลิปที่มียอดตรงกับออเดอร์ ระบบจะเปิดหน้าปัดน้ำแข็งให้รับเบอร์และรหัสผ่านทันทีโดยไม่ต้องรอแอดมิน
            </p>
          </details>
          <details className="faqItem">
            <summary>สั่งซื้อหลายแพ็กเกจหรือหลายวันพร้อมกันได้ไหม?</summary>
            <p>
              ได้ค่ะ กดเพิ่มแพ็กเกจที่ต้องการลงตะกร้าในหน้า <b>เลือกซื้อสินค้า</b> แล้วชำระยอดรวมครั้งเดียวในออเดอร์เดียว ระบบจะจ่ายบัญชีครบทุกรายการให้ทันที
            </p>
          </details>
          <details className="faqItem">
            <summary>ถ้าปิดหน้าเว็บไปก่อน หรือเปลี่ยนเครื่อง จะกลับมาดูรหัสเดิมยังไง?</summary>
            <p>
              เข้าไปที่หน้า <b>ออเดอร์ของฉัน</b> แล้วกรอก <b>เลขที่ออเดอร์ (EL-XXXXXX)</b> คู่กับ <b>ชื่อ LINE</b> ที่ใช้สั่งซื้อ
              เพื่อดึงออเดอร์และรหัสผ่านกลับมาดูได้ตลอดเวลาค่ะ
            </p>
          </details>
          <details className="faqItem">
            <summary>เข้าไม่ได้ หรือรหัสมีปัญหา ต้องทำยังไง?</summary>
            <p>
              ให้กดปุ่ม <b>เข้าไม่ได้ ขอเคลม</b> ภายใน 20 นาทีหลังจากระบบส่งรหัส แล้วทัก LINE ร้านพร้อมแจ้งเลขที่ออเดอร์
              แอดมินจะกดส่งบัญชีใหม่ทดแทนให้ทันทีค่ะ
            </p>
          </details>
        </div>
      </section>
    </>
  );
}
