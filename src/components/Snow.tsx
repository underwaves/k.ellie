import { useEffect, useRef } from 'react';
import { setBurst, still } from '../lib/ui';

/**
 * หิมะพื้นหลัง (z-index: 0) แยกเลเยอร์จากประกายคลิก/ใส่ตะกร้า (z-index: 25)
 * เพื่อให้หิมะตกลื่นคงที่ ไม่กระพริบซ้อนทับการ์ด และความเร็วสม่ำเสมอทุกจอ (60Hz–144Hz)
 */
export function Snow() {
  const snowRef = useRef<HTMLCanvasElement>(null);
  const sparkRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const snowCv = snowRef.current!;
    const sparkCv = sparkRef.current!;
    const sCtx = snowCv.getContext('2d')!;
    const pCtx = sparkCv.getContext('2d')!;

    type Flake = { x: number; y: number; r: number; v: number; sway: number; ph: number; star: boolean; alpha: number };
    type Part = { x: number; y: number; vx: number; vy: number; r: number; life: number; decay: number; star: boolean };

    let F: Flake[] = [];
    let P: Part[] = [];
    let w = innerWidth;
    let h = innerHeight;
    let color = 'rgba(165,198,236,.62)';
    let raf = 0;
    let lastTs = performance.now();
    let elapsed = 0;
    let sparkDirty = false;
    let lastTrail = { x: -999, y: -999 };

    const dot = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };

    const star4 = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => {
      const s = r * 2.1;
      const k = s * 0.24;
      ctx.beginPath();
      ctx.moveTo(x, y - s);
      ctx.quadraticCurveTo(x + k, y - k, x + s, y);
      ctx.quadraticCurveTo(x + k, y + k, x, y + s);
      ctx.quadraticCurveTo(x - k, y + k, x - s, y);
      ctx.quadraticCurveTo(x - k, y - k, x, y - s);
      ctx.closePath();
      ctx.fill();
    };

    const drawSnow = () => {
      sCtx.clearRect(0, 0, w, h);
      sCtx.fillStyle = color;
      for (const f of F) {
        if (f.star) {
          sCtx.globalAlpha = f.alpha * (0.55 + 0.45 * Math.sin(elapsed * 0.002 + f.ph));
          star4(sCtx, f.x, f.y, f.r);
        } else {
          sCtx.globalAlpha = f.alpha;
          dot(sCtx, f.x, f.y, f.r);
        }
      }
      sCtx.globalAlpha = 1;
    };

    const drawSparks = () => {
      if (!P.length && !sparkDirty) return;
      pCtx.clearRect(0, 0, w, h);
      if (!P.length) {
        sparkDirty = false;
        return;
      }
      sparkDirty = true;
      pCtx.fillStyle = color;
      for (const p of P) {
        pCtx.globalAlpha = Math.max(0, p.life);
        if (p.star) star4(pCtx, p.x, p.y, p.r);
        else dot(pCtx, p.x, p.y, p.r);
      }
      pCtx.globalAlpha = 1;
    };

    const drawColor = () => {
      color = getComputedStyle(document.documentElement).getPropertyValue('--flake').trim() || 'rgba(165,198,236,.62)';
      if (still) drawSnow();
    };

    const resize = () => {
      w = innerWidth;
      h = innerHeight;
      snowCv.width = w;
      snowCv.height = h;
      sparkCv.width = w;
      sparkCv.height = h;
      const count = Math.min(28, Math.max(14, (w / 42) | 0));
      F = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 1.2 + Math.random() * 2.0,
        v: 0.22 + Math.random() * 0.36,
        sway: 0.12 + Math.random() * 0.18,
        ph: Math.random() * Math.PI * 2,
        star: i % 5 === 0,
        alpha: 0.35 + Math.random() * 0.35,
      }));
      drawSnow();
    };

    const spawn = (x: number, y: number, n: number, power = 1) => {
      if (still || (!x && !y)) return;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = (0.8 + Math.random() * 3.0) * power;
        P.push({
          x,
          y,
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s - 1.1 * power,
          r: 1.3 + Math.random() * 1.6,
          life: 0.9,
          decay: 0.024 + Math.random() * 0.012,
          star: i % 2 === 0,
        });
      }
      if (P.length > 90) P = P.slice(-90);
    };

    setBurst((x, y, n) => spawn(x, y, n, 1.2));

    const tick = (ts: number) => {
      if (document.hidden) {
        lastTs = ts;
        raf = requestAnimationFrame(tick);
        return;
      }
      // จำกัดอัตราวาดหิมะ ~36 FPS เพื่อประหยัด CPU/GPU แต่ยังคงความลื่นตา
      if (ts - lastTs < 26 && !P.length) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(48, Math.max(4, ts - lastTs)) / 16.667;
      elapsed += ts - lastTs;
      lastTs = ts;

      for (const f of F) {
        f.y += f.v * dt;
        f.x += Math.sin(f.y * 0.018 + f.ph) * f.sway * dt;
        if (f.y > h + 10) {
          f.y = -10;
          f.x = Math.random() * w;
        }
        if (f.x > w + 10) f.x = -10;
        else if (f.x < -10) f.x = w + 10;
      }

      if (P.length) {
        for (const p of P) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vy += 0.06 * dt;
          p.vx *= Math.pow(0.985, dt);
          p.life -= p.decay * dt;
        }
        P = P.filter((p) => p.life > 0);
      }

      drawSnow();
      drawSparks();
      raf = requestAnimationFrame(tick);
    };

    const onMove = (e: PointerEvent) => {
      if (still || e.pointerType !== 'mouse') return;
      const d = Math.hypot(e.clientX - lastTrail.x, e.clientY - lastTrail.y);
      if (d > 68) {
        lastTrail = { x: e.clientX, y: e.clientY };
        P.push({
          x: e.clientX + (Math.random() - 0.5) * 6,
          y: e.clientY + (Math.random() - 0.5) * 6,
          vx: (Math.random() - 0.5) * 0.4,
          vy: -0.3 - Math.random() * 0.35,
          r: 1.3 + Math.random() * 0.9,
          life: 0.65,
          decay: 0.03,
          star: true,
        });
        if (P.length > 90) P = P.slice(-90);
      }
    };

    const onDown = (e: PointerEvent) => {
      if (still) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      spawn(e.clientX, e.clientY, 5, 0.7);
    };

    const onLeave = () => {
      lastTrail = { x: -999, y: -999 };
    };

    addEventListener('pointermove', onMove, { passive: true });
    addEventListener('pointerdown', onDown, { passive: true });
    addEventListener('pointerleave', onLeave);
    addEventListener('resize', resize);
    const mo = new MutationObserver(drawColor);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', drawColor);
    drawColor();
    resize();
    if (!still) {
      lastTs = performance.now();
      raf = requestAnimationFrame(tick);
    }
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerdown', onDown);
      removeEventListener('pointerleave', onLeave);
      removeEventListener('resize', resize);
      mo.disconnect();
      mq.removeEventListener('change', drawColor);
    };
  }, []);

  return (
    <>
      <canvas id="flakes" ref={snowRef} aria-hidden="true" />
      <canvas id="sparkles" ref={sparkRef} aria-hidden="true" />
    </>
  );
}
