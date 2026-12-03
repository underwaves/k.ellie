import { useState } from 'react';
import type { AppDeliveryFields } from '../../shared/catalog';
import type { AdminAppSummary } from '../lib/api';
import { api } from '../lib/api';
import { toast } from '../lib/ui';

function defaultsFor(app: Pick<AdminAppSummary, 'id' | 'name'>): Required<AppDeliveryFields> {
  const isXingtu = /xingtu|醒图|xvip|xsvip/i.test(`${app.id} ${app.name}`);
  const isMeitu = /meitu/i.test(`${app.id} ${app.name}`);
  return {
    countryCode: {
      enabled: isMeitu,
      label: 'รหัสประเทศ',
      link: false,
    },
    phone: {
      enabled: true,
      label: isXingtu ? 'ลิงก์รับเบอร์และรหัส' : 'เบอร์โทรเข้าสู่ระบบ',
      link: isXingtu,
    },
    password: { enabled: !isXingtu, label: 'รหัสผ่าน', link: false },
  };
}

function initialFields(apps: AdminAppSummary[], saved: Record<string, AppDeliveryFields>): Record<string, Required<AppDeliveryFields>> {
  const fields: Record<string, Required<AppDeliveryFields>> = {};
  for (const [k, v] of Object.entries(saved)) {
    const base = defaultsFor({ id: k, name: k });
    fields[k] = {
      countryCode: v.countryCode ?? base.countryCode,
      phone: v.phone ?? base.phone,
      password: v.password ?? base.password,
    };
  }
  for (const app of apps) {
    const base = defaultsFor(app);
    const cur = saved[app.id];
    fields[app.id] = {
      countryCode: cur?.countryCode ?? base.countryCode,
      phone: cur?.phone ?? base.phone,
      password: cur?.password ?? base.password,
    };
  }
  return fields;
}

export function AdminDeliveryFieldsForm({
  apps,
  deliveryFields,
  onSaved,
}: {
  apps: AdminAppSummary[];
  deliveryFields: Record<string, AppDeliveryFields>;
  onSaved: () => Promise<void>;
}) {
  const [fields, setFields] = useState(() => initialFields(apps, deliveryFields));
  const [selectedApp, setSelectedApp] = useState(apps[0]?.id || '');
  const [saving, setSaving] = useState(false);
  const current = selectedApp ? fields[selectedApp] ?? defaultsFor(apps.find((app) => app.id === selectedApp) ?? { id: selectedApp, name: selectedApp }) : null;

  const updateField = (field: 'countryCode' | 'phone' | 'password', update: Partial<AppDeliveryFields['phone']>) => {
    if (!selectedApp || !current) return;
    setFields((all) => ({ ...all, [selectedApp]: { ...current, [field]: { ...current[field], ...update } } }));
  };

  return (
    <form
      className="deliveryFieldsForm"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
          await api.admin.saveSettings('deliveryFields', fields);
          toast('บันทึกช่องข้อมูลหลังรับออเดอร์แล้ว');
          await onSaved();
        } catch (err: any) {
          toast(err.message || 'บันทึกช่องข้อมูลไม่สำเร็จ');
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2>ช่องข้อมูลที่ลูกค้าเห็นหลังรับออเดอร์</h2>
          <p className="muted">เลือกแอป แล้วติ๊กเปิดหรือปิดแต่ละช่องได้ เช่น Xingtu แสดงช่องเดียวเป็นลิงก์</p>
        </div>
        <button className="btn sm" disabled={saving}>{saving ? 'กำลังบันทึก…' : 'บันทึกช่องข้อมูล'}</button>
      </div>

      {apps.length > 0 ? (
        <>
          <div className="guideAppTabs" role="tablist" aria-label="เลือกแอปเพื่อตั้งค่าช่องข้อมูล">
            {apps.map((app) => (
              <button
                type="button"
                role="tab"
                aria-selected={selectedApp === app.id}
                className={'btn sm ' + (selectedApp === app.id ? '' : 'ghost')}
                key={app.id}
                onClick={() => setSelectedApp(app.id)}
              >
                {app.name}
              </button>
            ))}
          </div>

          {current && (
            <div className="deliveryFieldGrid">
              {(['countryCode', 'phone', 'password'] as const).map((field) => {
                const value = current[field];
                const title =
                  field === 'countryCode'
                    ? 'ช่องรหัสประเทศ (เช่น +852)'
                    : field === 'phone'
                      ? 'ช่องเบอร์โทร / ลิงก์'
                      : 'ช่องรหัสผ่าน';
                return (
                  <section className="deliveryFieldCard" key={field}>
                    <label className="check">
                      <input type="checkbox" checked={value.enabled} onChange={(e) => updateField(field, { enabled: e.target.checked })} />
                      <span><b>{title}</b><br /><small>{value.enabled ? 'แสดงช่องนี้ให้ลูกค้า' : 'ซ่อนช่องนี้จากลูกค้า'}</small></span>
                    </label>
                    <label className="field">
                      ชื่อช่องที่ลูกค้าเห็น
                      <input type="text" maxLength={80} value={value.label} onChange={(e) => updateField(field, { label: e.target.value })} />
                    </label>
                    <label className="check">
                      <input type="checkbox" checked={value.link} onChange={(e) => updateField(field, { link: e.target.checked })} />
                      <span>ค่าที่กรอกเป็นลิงก์ กดแล้วเปิดให้ลูกค้า</span>
                    </label>
                  </section>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <p className="muted">เพิ่มแอปก่อน แล้วจึงตั้งค่าช่องข้อมูลสำหรับแอปนั้นได้</p>
      )}
    </form>
  );
}
