import { useSyncExternalStore } from 'react';
import type { PackageDTO } from '../../shared/catalog';

const CART_KEY = 'ellie-cart-v1';

export type CartMap = Record<string, number>;

let cacheRaw = '';
let cacheMap: CartMap = {};
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

function readCart(): CartMap {
  try {
    const raw = localStorage.getItem(CART_KEY) || '{}';
    if (raw === cacheRaw) return cacheMap;
    const parsed = JSON.parse(raw);
    const out: CartMap = {};
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        const n = Math.floor(Number(v));
        if (typeof k === 'string' && n > 0 && n <= 10) out[k] = n;
      }
    }
    cacheRaw = raw;
    cacheMap = out;
    return out;
  } catch {
    return cacheMap;
  }
}

function writeCart(next: CartMap) {
  const clean: CartMap = {};
  for (const [k, v] of Object.entries(next)) {
    const n = Math.floor(Number(v));
    if (n > 0) clean[k] = Math.min(10, n);
  }
  const raw = JSON.stringify(clean);
  cacheRaw = raw;
  cacheMap = clean;
  try {
    localStorage.setItem(CART_KEY, raw);
  } catch {}
  emit();
}

export function useCart(): CartMap {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    readCart,
  );
}

export function setCartQty(packageId: string, qty: number, maxAvail = 10) {
  const cur = { ...readCart() };
  const clamped = Math.max(0, Math.min(qty, maxAvail, 10));
  if (clamped <= 0) delete cur[packageId];
  else cur[packageId] = clamped;
  writeCart(cur);
}

export function addToCart(packageId: string, maxAvail: number): boolean {
  if (maxAvail <= 0) return false;
  const cur = readCart();
  const curQty = cur[packageId] ?? 0;
  if (curQty >= Math.min(maxAvail, 10)) return false;
  setCartQty(packageId, curQty + 1, maxAvail);
  return true;
}

export function clearCart() {
  writeCart({});
}

export interface CartLine {
  pkg: PackageDTO;
  qty: number;
  subtotal: number;
}

export function resolveCart(cart: CartMap, pkgs: PackageDTO[]) {
  const lines: CartLine[] = [];
  let totalQty = 0;
  let totalPrice = 0;
  for (const p of pkgs) {
    const rawQty = cart[p.id] ?? 0;
    if (rawQty <= 0) continue;
    const qty = Math.min(rawQty, Math.max(0, p.available), 10);
    if (qty <= 0) continue;
    const subtotal = p.price * qty;
    lines.push({ pkg: p, qty, subtotal });
    totalQty += qty;
    totalPrice += subtotal;
  }
  return { lines, totalQty, totalPrice };
}
