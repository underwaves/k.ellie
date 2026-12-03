import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { toast } from '../lib/ui';

type GuideImage = { id: string; key?: string; src?: string; caption: string };
type AppGuide = { title: string; note: string; steps: string[]; images: GuideImage[] };

function imageSrc(appId: string, image: GuideImage) {
  if (image.key) return `/api/guide-images/${encodeURIComponent(appId)}/${encodeURIComponent(image.id)}?v=${encodeURIComponent(image.key.slice(-12))}`;
  return image.src || '';
}

export function AdminGuideForm({ guide, onSaved }: { guide: any; onSaved: () => Promise<void> }) {
  const [generalSteps, setGeneralSteps] = useState<string>((guide.steps || []).join('\n'));
  const [generalNote, setGeneralNote] = useState<string>(guide.note || '');
  const [appGuides, setAppGuides] = useState<Record<string, AppGuide>>(guide.appGuides || {});
  const [activeApp, setActiveApp] = useState<string>(Object.keys(guide.appGuides || {})[0] || '');
  const [draftGuideIds, setDraftGuideIds] = useState<Set<string>>(new Set());
  const [busyImage, setBusyImage] = useState<string | null>(null);

  useEffect(() => {
    const next = guide.appGuides || {};
    setGeneralSteps((guide.steps || []).join('\n'));
    setGeneralNote(guide.note || '');
    setAppGuides(next);
    setActiveApp((current) => (current in next ? current : Object.keys(next)[0] || ''));
  }, [guide]);

  const current = appGuides[activeApp];
  const updateApp = (update: Partial<AppGuide>) => {
    setAppGuides((all) => ({ ...all, [activeApp]: { ...all[activeApp], ...update } }));
  };
  const addAppGuide = () => {
    const id = `app-${crypto.randomUUID()}`;
    setAppGuides((all) => ({ ...all, [id]: { title: 'แอปใหม่', note: '', steps: [], images: [] } }));
    setDraftGuideIds((drafts) => new Set(drafts).add(id));
    setActiveApp(id);
  };
  const removeAppGuide = () => {
    const remaining = Object.fromEntries(Object.entries(appGuides).filter(([id]) => id !== activeApp));
    setAppGuides(remaining);
    setDraftGuideIds((drafts) => new Set([...drafts].filter((id) => id !== activeApp)));
    setActiveApp(Object.keys(remaining)[0] || '');
    toast('นำคู่มือออกจากรายการแล้ว กดบันทึกคู่มือเพื่อยืนยัน');
  };

  return (
    <form
      className="adminGuideForm"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const cleanAppGuides = Object.fromEntries(
            Object.entries(appGuides).map(([id, appGuide]) => [
              id,
              { ...appGuide, images: appGuide.images.filter((image) => image.key || image.src) },
            ]),
          );
          await api.admin.saveSettings('guide', {
            steps: generalSteps.split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
            note: generalNote,
            appGuides: cleanAppGuides,
            replaceAppGuides: true,
          });
          setDraftGuideIds(new Set());
          toast('บันทึกคู่มือการเข้าใช้งานแล้ว');
          await onSaved();
        } catch (err: any) {
          toast(err.message || 'บันทึกคู่มือไม่สำเร็จ');
        }
      }}
    >
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2>คู่มือเข้าใช้งานแต่ละแอป (หน้า /guide)</h2>
          <p className="muted">แก้ข้อความและภาพประกอบได้ที่นี่ ภาพจะแสดงให้ลูกค้าเห็นบนหน้าคู่มือ</p>
        </div>
          <div className="row">
            <button type="button" className="btn sm ghost" onClick={addAppGuide}>+ เพิ่มคู่มือแอป</button>
            <button className="btn sm">บันทึกคู่มือ</button>
          </div>
      </div>

      <label className="field">
        หมายเหตุทั่วไป
        <input type="text" value={generalNote} onChange={(e) => setGeneralNote(e.target.value)} />
      </label>
      <label className="field">
        ขั้นตอนทั่วไป (บรรทัดละ 1 ข้อ)
        <textarea rows={3} value={generalSteps} onChange={(e) => setGeneralSteps(e.target.value)} />
      </label>

      {Object.keys(appGuides).length > 0 ? (
        <>
          <div className="guideAppTabs" role="tablist" aria-label="เลือกคู่มือที่ต้องการแก้ไข">
            {Object.entries(appGuides).map(([id, appGuide]) => (
              <button
                type="button"
                role="tab"
                aria-selected={activeApp === id}
                className={'btn sm ' + (activeApp === id ? '' : 'ghost')}
                key={id}
                onClick={() => setActiveApp(id)}
              >
                {appGuide.title || id}
              </button>
            ))}
          </div>

          {current && (
            <div className="adminAppGuide">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="muted">แก้ไขรายละเอียดและภาพของแอปนี้</span>
                <button type="button" className="linkbtn" onClick={removeAppGuide}>ลบคู่มือนี้</button>
              </div>
              <label className="field">
                ชื่อแอปที่แสดง
                <input type="text" maxLength={100} value={current.title} onChange={(e) => updateApp({ title: e.target.value })} />
              </label>
              <label className="field">
                คำแนะนำก่อนเริ่ม
                <textarea rows={2} maxLength={800} value={current.note} onChange={(e) => updateApp({ note: e.target.value })} />
              </label>
              <label className="field">
                ขั้นตอนสำหรับแอปนี้ (บรรทัดละ 1 ข้อ)
                <textarea rows={4} value={(current.steps || []).join('\n')} onChange={(e) => updateApp({ steps: e.target.value.split(/\r?\n/) })} />
              </label>
              <div className="adminGuideImages">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <b>ภาพประกอบ</b>
                  <button
                    type="button"
                    className="btn sm ghost"
                    onClick={() => updateApp({ images: [...current.images, { id: crypto.randomUUID(), caption: '' }] })}
                  >
                    + เพิ่มภาพ
                  </button>
                </div>
                {current.images.length > 0 ? (
                  <div className="adminGuideImageList">
                    {current.images.map((image, index) => {
                      const preview = imageSrc(activeApp, image);
                      const isBusy = busyImage === image.id;
                      return (
                        <div className="adminGuideImageCard" key={image.id}>
                          <div className="adminGuideImagePreview">
                            {preview ? <img src={preview} alt={image.caption || `${current.title} ภาพที่ ${index + 1}`} /> : <span>เลือกรูปเพื่ออัปโหลด</span>}
                          </div>
                          <div className="adminGuideImageFields">
                            <label className="field">
                              คำบรรยายภาพที่ {index + 1}
                              <input
                                type="text"
                                maxLength={200}
                                value={image.caption}
                                onChange={(e) => updateApp({ images: current.images.map((entry) => entry.id === image.id ? { ...entry, caption: e.target.value } : entry) })}
                              />
                            </label>
                            <div className="row">
                              <label className="btn sm ghost mediaUploadBtn">
                                {isBusy ? 'กำลังอัปโหลด…' : draftGuideIds.has(activeApp) ? 'บันทึกคู่มือก่อนอัปโหลด' : preview ? 'เปลี่ยนภาพ' : 'อัปโหลดภาพ'}
                                <input
                                  key={image.id + (image.key || '')}
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  disabled={isBusy || draftGuideIds.has(activeApp)}
                                  onChange={async (e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = '';
                                    if (!file) return;
                                    setBusyImage(image.id);
                                    try {
                                      const uploaded = await api.admin.uploadGuideImage(activeApp, image.id, file);
                                      setAppGuides((all) => {
                                        const appGuide = all[activeApp];
                                        const found = appGuide.images.some((entry) => entry.id === image.id);
                                        const images = found
                                          ? appGuide.images.map((entry) => entry.id === image.id ? { ...entry, key: uploaded.key, src: undefined } : entry)
                                          : [...appGuide.images, { ...image, key: uploaded.key }];
                                        return { ...all, [activeApp]: { ...appGuide, images } };
                                      });
                                      toast('อัปโหลดภาพคู่มือแล้ว');
                                    } catch (err: any) {
                                      toast(err.message || 'อัปโหลดภาพไม่สำเร็จ');
                                    } finally {
                                      setBusyImage(null);
                                    }
                                  }}
                                />
                              </label>
                              <button
                                type="button"
                                className="linkbtn"
                                disabled={isBusy}
                                onClick={async () => {
                                  setBusyImage(image.id);
                                  try {
                                    if (image.key || image.src) await api.admin.deleteGuideImage(activeApp, image.id);
                                    updateApp({ images: current.images.filter((entry) => entry.id !== image.id) });
                                    toast('นำภาพออกจากคู่มือแล้ว');
                                  } catch (err: any) {
                                    toast(err.message || 'ลบภาพไม่สำเร็จ');
                                  } finally {
                                    setBusyImage(null);
                                  }
                                }}
                              >
                                ลบภาพ
                              </button>
                            </div>
                            {draftGuideIds.has(activeApp) && <small className="muted">บันทึกคู่มือแอปใหม่ก่อน แล้วจึงอัปโหลดภาพประกอบได้</small>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="muted">ยังไม่มีภาพสำหรับแอปนี้</p>
                )}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="emptyGuideAdmin">
          <p>ยังไม่มีคู่มือแอป เพิ่มคู่มือใหม่ได้เลย</p>
          <button type="button" className="btn sm ghost" onClick={addAppGuide}>+ เพิ่มคู่มือแอป</button>
        </div>
      )}
    </form>
  );
}
