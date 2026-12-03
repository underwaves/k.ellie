import type {
  AppDTO,
  CardTone,
  CouponPreviewDTO,
  MediaSlot,
  OrderView,
  PackageDTO,
  PublicSettings,
  ReviewDTO,
  SlipResultDTO,
} from '../../shared/catalog';

export interface AdminAppSummary extends AppDTO {
  hasCustomIcon: boolean;
  packageCount: number;
  activePackageCount: number;
  availableStock: number;
  soldCount: number;
}

export interface AdminPackageDetail {
  id: string;
  appId: string;
  days: number;
  price: number;
  active: boolean;
  sortOrder: number;
  available: number;
  reserved: number;
  sold: number;
  disabled: number;
}

export interface AdminAppDetailResponse {
  app: AppDTO & { hasCustomIcon: boolean };
  packages: AdminPackageDetail[];
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'svip-ellie');
  try {
    res = await fetch('/api' + path, { credentials: 'same-origin', ...init, headers });
  } catch {
    throw new ApiError(0, 'network', 'เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่');
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error', data.message ?? 'เกิดข้อผิดพลาด');
  return data as T;
}

const body = (method: string, data?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: data === undefined ? undefined : JSON.stringify(data),
});

export const api = {
  bootstrap: () =>
    req<{
      apps: AppDTO[];
      packages: PackageDTO[];
      settings: PublicSettings;
      reviews: { reviews: ReviewDTO[]; count: number; avg: number };
    }>('/bootstrap'),
  apps: () => req<AppDTO[]>('/apps'),
  packages: () => req<PackageDTO[]>('/packages'),
  settings: () => req<PublicSettings>('/settings'),
  createOrder: (packageId: string, line: string, agree: boolean, couponCode?: string) =>
    req<OrderView>('/orders', body('POST', { packageId, line, agree, couponCode })),
  createCartOrder: (items: { packageId: string; qty: number }[], line: string, agree: boolean, couponCode?: string) =>
    req<OrderView>('/orders', body('POST', { items, line, agree, couponCode })),
  previewCoupon: (code: string, items: { packageId: string; qty: number }[]) =>
    req<CouponPreviewDTO>('/coupons/preview', body('POST', { code, items })),
  reviews: () => req<{ reviews: ReviewDTO[]; count: number; avg: number }>('/reviews'),
  submitReview: (token: string, rating: number, comment: string, name?: string) =>
    req('/orders/' + token + '/review', body('POST', { rating, comment, name })),
  lookupOrder: (code: string, line: string) => req<OrderView>('/orders/lookup', body('POST', { code, line })),
  order: (token: string) => req<OrderView>(`/orders/${token}`),
  submitSlip: (token: string, file: File) => {
    const fd = new FormData();
    fd.append('slip', file);
    return req<SlipResultDTO>(`/orders/${token}/slip`, { method: 'POST', body: fd });
  },
  reveal: (token: string) => req<OrderView>(`/orders/${token}/reveal`, body('POST')),
  cancelOrder: (token: string) => req<OrderView>(`/orders/${token}/cancel`, body('POST', {})),
  claim: (token: string, reason?: string) => req<OrderView>(`/orders/${token}/claim`, body('POST', { reason })),

  admin: {
    status: () => req<{ hasAdmin: boolean; admin: { email: string } | null }>('/admin/status'),
    bootstrap: (email: string, password: string) => req<{ admin: { email: string } }>('/admin/bootstrap', body('POST', { email, password })),
    login: (email: string, password: string) => req<{ admin: { email: string } }>('/admin/login', body('POST', { email, password })),
    logout: () => req('/admin/logout', body('POST')),
    me: () => req<{ admin: { email: string } }>('/admin/me'),
    changePassword: (currentPassword: string, newPassword: string) =>
      req('/admin/password', body('POST', { currentPassword, newPassword })),
    dashboard: () => req<{ salesToday: number; ordersToday: number; available: number; openClaims: number; manualReview: number }>('/admin/dashboard'),
    analytics: () =>
      req<{
        days: { label: string; revenue: number; orders: number }[];
        last30Days: { orders: number; revenue: number; discount: number };
        topPackages: { name: string; orders: number; revenue: number }[];
      }>('/admin/analytics'),

    // ระบบจัดการแอปและแพ็กเกจรายแอป
    apps: () => req<AdminAppSummary[]>('/admin/apps'),
    appDetail: (id: string) => req<AdminAppDetailResponse>(`/admin/apps/${encodeURIComponent(id)}`),
    createApp: (data: {
      id?: string;
      name: string;
      short?: string;
      tagline?: string;
      badge?: string;
      tier?: string;
      tagChip?: string;
      tone?: CardTone;
      description?: string;
      note?: string;
      loginGuide?: string;
      initialPackages?: { days: number; price: number }[];
    }) => req<AdminAppDetailResponse>('/admin/apps', body('POST', data)),
    updateApp: (
      id: string,
      data: Partial<{
        name: string;
        short: string;
        tagline: string;
        badge: string;
        tier: string;
        tagChip: string;
        tone: CardTone;
        description: string;
        note: string;
        loginGuide: string;
        active: boolean;
        sortOrder: number;
      }>,
    ) => req<AdminAppDetailResponse>(`/admin/apps/${encodeURIComponent(id)}`, body('PATCH', data)),
    deleteApp: (id: string) => req<{ ok: boolean }>(`/admin/apps/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    uploadAppIcon: (id: string, file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return req<AdminAppDetailResponse>(`/admin/apps/${encodeURIComponent(id)}/icon`, { method: 'PUT', body: fd });
    },
    deleteAppIcon: (id: string) => req<AdminAppDetailResponse>(`/admin/apps/${encodeURIComponent(id)}/icon`, { method: 'DELETE' }),

    createPackage: (data: { appId: string; days: number; price: number }) =>
      req<{ id: string; appId: string; days: number; price: number; active: boolean }>('/admin/packages', body('POST', data)),
    updatePackage: (id: string, data: { price?: number; days?: number; active?: boolean }) =>
      req(`/admin/packages/${encodeURIComponent(id)}`, body('PATCH', data)),
    deletePackage: (id: string) => req<{ ok: boolean }>(`/admin/packages/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    replaceAccount: (id: string, accountId?: string) =>
      req<{ ok: boolean; newPhone: string; replacedPhone?: string | null }>(
        `/admin/orders/${id}/replace-account`,
        body('POST', accountId ? { accountId } : {}),
      ),
    coupons: () => req<any[]>('/admin/coupons'),
    createCoupon: (data: { code: string; type: 'fixed' | 'percent'; value: number; minOrder: number; maxUses: number; expiresDays: number }) =>
      req('/admin/coupons', body('POST', data)),
    toggleCoupon: (code: string, active: boolean) => req(`/admin/coupons/${encodeURIComponent(code)}`, body('PATCH', { active })),
    deleteCoupon: (code: string) => req(`/admin/coupons/${encodeURIComponent(code)}`, { method: 'DELETE' }),
    reviews: () => req<any[]>('/admin/reviews'),
    toggleReview: (id: string, visible: boolean) => req(`/admin/reviews/${id}`, body('PATCH', { visible })),
    deleteReview: (id: string) => req(`/admin/reviews/${id}`, { method: 'DELETE' }),
    stock: () => req<any[]>('/admin/stock'),
    accounts: (packageId: string) => req<any[]>(`/admin/stock/${packageId}`),
    addAccounts: (data: { packageId: string; countryCode?: string; phone?: string; password?: string; count?: number; bulk?: string }) =>
      req<{ added: number; skipped: number }>('/admin/accounts', body('POST', data)),
    accountPassword: (id: string) => req<{ phone: string; password: string }>(`/admin/accounts/${id}/password`),
    updateAccount: (id: string, data: { countryCode?: string; phone?: string; password?: string; status?: 'disabled' | 'available' }) =>
      req(`/admin/accounts/${id}`, body('PATCH', data)),
    setAccount: (id: string, status: 'disabled' | 'available') => req(`/admin/accounts/${id}`, body('PATCH', { status })),
    deleteAccount: (id: string) => req(`/admin/accounts/${id}`, { method: 'DELETE' }),
    setPrice: (id: string, price: number, active?: boolean) => req(`/admin/packages/${encodeURIComponent(id)}`, body('PATCH', { price, active })),
    orders: (status?: string, q?: string) => {
      const qs = new URLSearchParams();
      if (status) qs.set('status', status);
      if (q) qs.set('q', q);
      const s = qs.toString();
      return req<any[]>('/admin/orders' + (s ? `?${s}` : ''));
    },
    approve: (id: string) => req(`/admin/orders/${id}/approve`, body('POST')),
    reject: (id: string) => req(`/admin/orders/${id}/reject`, body('POST')),
    closeClaim: (id: string, note?: string) => req(`/admin/orders/${id}/close-claim`, body('POST', { note })),
    auditLogs: () => req<any[]>('/admin/audit'),
    testNotify: () => req<{ sent: string[]; errors: string[] }>('/admin/notify/test', body('POST', {})),
    slipOkQuota: () => req<{ branchId: string; quota: number; overQuota: number }>('/admin/slip-api/quota'),
    rejected: () => req<any[]>('/admin/slips/rejected'),
    settings: () => req<any>('/admin/settings'),
    saveSettings: (key: string, data: unknown) => req<any>(`/admin/settings/${key}`, body('PUT', data)),
    uploadGuideImage: (appId: string, imageId: string, file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return req<{ id: string; key: string }>(`/admin/guide-images/${encodeURIComponent(appId)}/${encodeURIComponent(imageId)}`, { method: 'PUT', body: fd });
    },
    deleteGuideImage: (appId: string, imageId: string) =>
      req<{ ok: boolean }>(`/admin/guide-images/${encodeURIComponent(appId)}/${encodeURIComponent(imageId)}`, { method: 'DELETE' }),
    uploadQr: (file: File) => {
      const fd = new FormData();
      fd.append('qr', file);
      return req('/admin/qr', { method: 'PUT', body: fd });
    },
    uploadMedia: (slot: MediaSlot, file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return req(`/admin/media/${slot}`, { method: 'PUT', body: fd });
    },
    deleteMedia: (slot: MediaSlot) => req(`/admin/media/${slot}`, { method: 'DELETE' }),
  },
};
