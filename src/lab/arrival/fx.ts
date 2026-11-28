// The drawing pieces of the arrival page's entrance: speed streaks and a black hole. Small on purpose, so
// each can be read on its own. world.ts puts them together.

export const TAU = Math.PI * 2;
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t), 3);
export const easeIn = (t: number) => Math.pow(clamp(t), 3);
export const easeIO = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** A small seeded random number generator, so a film capture plays the same every time. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------------------
// Speed: every streak is a dot flying at the viewer, drawn as a line from where it was to where it is.

export interface Star {
  /** direction from the centre */
  a: number;
  /** distance from the viewer: 1 is far, 0 is here */
  z: number;
  w: number;
}
export function makeStars(n: number, rnd: () => number): Star[] {
  return Array.from({ length: n }, () => ({ a: rnd() * TAU, z: 0.05 + rnd() * 0.95, w: 0.6 + rnd() * 1.4 }));
}
export function stepStars(stars: Star[], speed: number, dt: number, rnd: () => number) {
  for (const s of stars) {
    s.z -= speed * dt * 0.42;
    if (s.z <= 0.03) {
      s.z = 1;
      s.a = rnd() * TAU;
    } else if (s.z > 1) s.z = 0.05;
  }
}
/** `pull` (0..1) drags every streak back towards the centre. */
export function drawStars(ctx: CanvasRenderingContext2D, cx: number, cy: number, reach: number, stars: Star[], speed: number, pull = 0, color = '255,255,255') {
  ctx.lineCap = 'round';
  for (const s of stars) {
    // 0.11 puts half the dots past a fifth of the way out, so the edges of the screen get their share
    const near = (reach * 0.11) / s.z;
    const far = (reach * 0.11) / Math.min(1.25, s.z + 0.012 + Math.abs(speed) * 0.085 * s.z);
    if (far > reach * 1.3) continue;
    const k = 1 - pull;
    const cos = Math.cos(s.a);
    const sin = Math.sin(s.a);
    ctx.strokeStyle = `rgba(${color},${clamp((1 - s.z) * 1.5 + 0.08).toFixed(3)})`;
    ctx.lineWidth = s.w * (0.5 + (1 - s.z) * 1.9);
    ctx.beginPath();
    ctx.moveTo(cx + cos * far * k, cy + sin * far * k);
    ctx.lineTo(cx + cos * near * k, cy + sin * near * k);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------------------------------------
// A black hole: a black disc, a tilted ring drawn in two halves (one behind the disc, one in front), a thin
// bright circle hugging the edge, and the far side of the ring bent up over the top.

export function drawHole(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, t: number, spin = 1, tilt = 0.3, heat = 1) {
  if (R < 0.5) return;
  const bands: [number, string, number, number[], number][] = [
    [2.75, '#ef6f4d', 1.5, [R * 0.5, R * 0.34], 0.5],
    [2.35, '#f5a524', 3, [R * 0.9, R * 0.22], 0.8],
    [1.98, '#ffd98a', 4.5, [R * 1.3, R * 0.16], 1.15],
    [1.66, '#fff1d0', 3, [R * 0.7, R * 0.12], 1.6],
    [1.42, '#f5a524', 2, [R * 0.3, R * 0.1], 2.2],
  ];
  const half = (from: number, to: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.16);
    ctx.scale(1, tilt);
    ctx.lineCap = 'butt';
    for (const [k, col, w, dash, v] of bands) {
      ctx.strokeStyle = col;
      ctx.globalAlpha = clamp(heat);
      ctx.lineWidth = (w * R) / 46 / Math.max(0.2, tilt) * 0.55;
      ctx.setLineDash(dash);
      ctx.lineDashOffset = -t * spin * v * R * 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, R * k, from, to);
      ctx.stroke();
    }
    ctx.restore();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  };
  // the far half of the ring, behind the hole
  half(Math.PI, TAU);
  // the far side again, bent over the top by the hole's gravity
  ctx.strokeStyle = '#f5a524';
  ctx.globalAlpha = clamp(heat) * 0.9;
  ctx.lineWidth = Math.max(1.5, R * 0.07);
  ctx.setLineDash([R * 0.8, R * 0.18]);
  ctx.lineDashOffset = -t * spin * R * 1.1;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.3, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  // the hole itself and the thin ring of light at its edge
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#fff1d0';
  ctx.globalAlpha = clamp(heat);
  ctx.lineWidth = Math.max(1, R * 0.035);
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.06, 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = 1;
  // the near half of the ring, in front
  half(0, Math.PI);
}
