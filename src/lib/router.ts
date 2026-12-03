import { useSyncExternalStore } from 'react';

// เราเตอร์เล็กๆ แบบ path + query (Workers ส่ง index.html ให้ทุกเส้นทางที่ไม่ใช่ /api)
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
addEventListener('popstate', emit);

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (to !== location.pathname + location.search) {
    history[opts.replace ? 'replaceState' : 'pushState'](null, '', to);
    emit();
  } else emit();
  scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
}

export function usePath() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => location.pathname,
  );
}

export function useSearch() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => location.search,
  );
}

// คลิกลิงก์ภายในเว็บไม่ต้องโหลดหน้าใหม่
document.addEventListener('click', (e) => {
  const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.hasAttribute('download')) return;
  const url = new URL(a.href);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.preventDefault();
  navigate(url.pathname + url.search);
});
