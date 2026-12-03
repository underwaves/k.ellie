import { useSyncExternalStore } from 'react';
import { APPS, setRuntimeApps, type AppDTO, type MediaSlot } from '../../shared/catalog';

export type MediaMap = Partial<Record<MediaSlot, string>>;

let currentMedia: MediaMap = {};
let currentApps: AppDTO[] = APPS;
const subs = new Set<() => void>();

function emit() {
  subs.forEach((f) => f());
}

export function setMediaMap(next: MediaMap | undefined) {
  const clean = next ?? {};
  if (JSON.stringify(clean) === JSON.stringify(currentMedia)) return;
  currentMedia = clean;
  emit();
}

export function setAppsStore(next: AppDTO[] | undefined) {
  if (!Array.isArray(next) || next.length === 0) return;
  setRuntimeApps(next);
  if (JSON.stringify(next) === JSON.stringify(currentApps)) return;
  currentApps = next;
  emit();
}

export function useMedia(): MediaMap {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => currentMedia,
  );
}

export function useApps(): AppDTO[] {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => currentApps,
  );
}
