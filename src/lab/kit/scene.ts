// A canvas scene in the site's isometric hairline style: sizing, a spring camera that keeps a chosen part of
// the world inside the clear area of the stage, a slight lean towards the pointer, and the drawing pieces
// every lab scene shares (blocks, square handles, small caps labels, the owl).

import { Clock, DT } from './clock';

export const C = Math.cos(Math.PI / 6);
export const S = 0.5;

export type P3 = [number, number, number];
export interface Pal {
  top: string;
  left: string;
  right: string;
  line: string;
}

/** The tile tones used across the lab. Light = people, mid grey = the model, dark = the app, amber = the point. */
export const TONES = {
  user: { top: '#f3f3f3', left: '#c6c6c6', right: '#a3a3a3', line: 'rgba(0,0,0,0.42)' },
  ai: { top: '#7d7d7d', left: '#606060', right: '#4c4c4c', line: 'rgba(0,0,0,0.5)' },
  system: { top: '#2b2b2b', left: '#272727', right: '#242424', line: 'rgba(255,255,255,0.6)' },
  fact: { top: '#f5a524', left: '#cf8616', right: '#a96c0e', line: 'rgba(0,0,0,0.45)' },
  summary: { top: '#dcdcdc', left: '#b2b2b2', right: '#939393', line: 'rgba(0,0,0,0.42)' },
} satisfies Record<string, Pal>;

/** A tone mixed half way into the page background, for things that are set aside. */
export function dimmed(hex: string) {
  if (!hex.startsWith('#')) return hex;
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(c * 0.5 + 0x23 * 0.5);
  return `rgb(${mix(n >> 16)},${mix((n >> 8) & 255)},${mix(n & 255)})`;
}

export const LINE = 'rgba(239,239,239,0.62)';
export const LINE_DIM = 'rgba(239,239,239,0.26)';

const OWL = {
  earL: new Path2D('M12 22 L13 3 L24 13 Z'),
  earR: new Path2D('M52 22 L51 3 L40 13 Z'),
  wingL: new Path2D('M11 44 C8 56 11 68 19 74 C17 64 17 54 19 44 Z'),
  wingR: new Path2D('M53 44 C56 56 53 68 45 74 C47 64 47 54 45 44 Z'),
  chev: new Path2D(
    'M24 50l2 2 2-2M30 50l2 2 2-2M36 50l2 2 2-2M23.5 56l2 2 2-2M29.5 56l2 2 2-2M35.5 56l2 2 2-2M26 62l2 2 2-2M33 62l2 2 2-2',
  ),
  brow: new Path2D('M13.5 18.5 Q22 16.5 30 21.5M50.5 18.5 Q42 16.5 34 21.5'),
  beak: new Path2D('M29.5 33 L34.5 33 L32 39 Z'),
  feet: new Path2D('M25 74v4M23 74.5l-1.5 3.5M27 74.5l1.5 3.5M39 74v4M37 74.5l-1.5 3.5M41 74.5l1.5 3.5'),
};

/** What draw() gets from begin(): world -> css px, and path helpers that take world points. */
export interface Pen {
  X: (x: number, y: number, z?: number) => number;
  Y: (x: number, y: number, z?: number) => number;
  poly: (pts: P3[]) => void;
  seg: (a: P3, b: P3) => void;
  /** css px per world unit */
  u: number;
  ox: number;
  oy: number;
}

export class Scene extends Clock {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  W = 0;
  H = 0;
  dpr = 1;
  cam = { x: 0, y: 0, z: 30, tx: 0, ty: 0, tz: 30, vx: 0, vy: 0, vz: 0 };
  /** viewport insets in css px that the framing keeps clear (text column, panels) */
  inset = { l: 24, r: 24, t: 24, b: 24 };
  /** the most the camera zooms in, in css px per world unit */
  maxZoom = 92;
  protected pointer: { x: number; y: number } | null = null;
  protected leanX = 0;
  protected leanY = 0;
  onFrame: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    super();
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.measure();
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
    });
    canvas.addEventListener('pointerleave', () => (this.pointer = null));
  }

  // ---- size and camera -------------------------------------------------------------------------------

  private measure() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = Math.max(1, r.width);
    this.H = Math.max(1, r.height);
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
  }
  resize() {
    this.measure();
    this.reframe();
  }
  /** Point the camera again after a resize. Scenes override this with their own framing. */
  protected reframe() {}

  /** Point the camera so these projected points (from iso()) fill the clear area of the stage. */
  fit(pts: [number, number][], snap = false) {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const bw = Math.max(...xs) - Math.min(...xs);
    const bh = Math.max(...ys) - Math.min(...ys);
    const aw = Math.max(80, this.W - this.inset.l - this.inset.r);
    const ah = Math.max(80, this.H - this.inset.t - this.inset.b);
    const z = Math.min(aw / bw, ah / bh, this.maxZoom);
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
    const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    // camera centre is offset so the framed part sits in the middle of the clear area
    this.cam.tz = z;
    this.cam.tx = cx - (this.inset.l - this.inset.r) / 2 / z;
    this.cam.ty = cy - (this.inset.t - this.inset.b) / 2 / z;
    if (snap || this.reduce) {
      this.cam.x = this.cam.tx;
      this.cam.y = this.cam.ty;
      this.cam.z = this.cam.tz;
      this.cam.vx = this.cam.vy = this.cam.vz = 0;
    }
  }

  /** world -> css px */
  project(x: number, y: number, z = 0): [number, number] {
    const [px, py] = iso(x, y, z);
    return [this.W / 2 + (px - this.cam.x) * this.cam.z + this.leanX, this.H / 2 + (py - this.cam.y) * this.cam.z + this.leanY];
  }

  // ---- clock ------------------------------------------------------------------------------------------

  protected update() {
    const cam = this.cam;
    for (const [p, v, t] of [['x', 'vx', 'tx'], ['y', 'vy', 'ty'], ['z', 'vz', 'tz']] as const) {
      const a = (cam[t] - cam[p]) * 28 - cam[v] * 10.5;
      cam[v] += a * DT;
      cam[p] += cam[v] * DT;
    }
    this.advance();
  }
  /** One step of the scene's own motion, after the camera has moved. */
  protected advance() {}

  // ---- drawing ---------------------------------------------------------------------------------------

  /** Clear the canvas and return the pen for this frame. Call first in draw(). */
  protected begin(): Pen {
    const { ctx, W, H, dpr, cam } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // the scene leans a little towards the pointer
    const lean = this.pointer && !this.reduce ? [(this.pointer.x / W - 0.5) * -14, (this.pointer.y / H - 0.5) * -9] : [0, 0];
    this.leanX += (lean[0] - this.leanX) * 0.06;
    this.leanY += (lean[1] - this.leanY) * 0.06;
    const ox = W / 2 - cam.x * cam.z + this.leanX;
    const oy = H / 2 - cam.y * cam.z + this.leanY;
    const u = cam.z;
    const X = (x: number, y: number, _z = 0) => ox + (x - y) * C * u;
    const Y = (x: number, y: number, z = 0) => oy + ((x + y) * S - z) * u;
    const poly = (pts: P3[]) => {
      ctx.beginPath();
      pts.forEach(([x, y, z], i) => (i ? ctx.lineTo(X(x, y, z), Y(x, y, z)) : ctx.moveTo(X(x, y, z), Y(x, y, z))));
    };
    const seg = (a: P3, b: P3) => {
      ctx.moveTo(X(...a), Y(...a));
      ctx.lineTo(X(...b), Y(...b));
    };
    ctx.lineJoin = 'round';
    return { X, Y, poly, seg, u, ox, oy };
  }

  /** The floor grid, fading out with distance from (cx, cy). */
  protected grid(pen: Pen, x0: number, x1: number, y0: number, y1: number, cx: number, cy: number, reach: number) {
    const { ctx } = this;
    const { X, Y, seg, u } = pen;
    ctx.lineWidth = 1;
    const mid = [X(cx, cy), Y(cx, cy)];
    const fade = ctx.createRadialGradient(mid[0], mid[1], u * 3, mid[0], mid[1], u * reach);
    fade.addColorStop(0, 'rgba(255,255,255,0.085)');
    fade.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = fade;
    ctx.beginPath();
    for (let x = x0; x <= x1; x++) seg([x, y0, 0], [x, y1, 0]);
    for (let y = y0; y <= y1; y++) seg([x0, y, 0], [x1, y, 0]);
    ctx.stroke();
  }

  /** A solid box: the two near sides, then the top. */
  protected block(pen: Pen, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, pal: Pal) {
    const { ctx } = this;
    const { poly } = pen;
    ctx.lineWidth = 1;
    ctx.strokeStyle = pal.line;
    poly([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]);
    ctx.closePath();
    ctx.fillStyle = pal.left;
    ctx.fill();
    ctx.stroke();
    poly([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]);
    ctx.closePath();
    ctx.fillStyle = pal.right;
    ctx.fill();
    ctx.stroke();
    poly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
    ctx.closePath();
    ctx.fillStyle = pal.top;
    ctx.fill();
    ctx.stroke();
  }

  /** The twelve edges of a wireframe box, back edges dim. Handles on every corner. */
  protected wire(pen: Pen, x0: number, x1: number, y0: number, y1: number, z1: number, part: 'back' | 'front') {
    const { ctx } = this;
    const { X, Y, seg } = pen;
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (part === 'back') {
      ctx.strokeStyle = LINE_DIM;
      seg([x0, y0, 0], [x1, y0, 0]);
      seg([x0, y0, 0], [x0, y1, 0]);
      seg([x0, y0, 0], [x0, y0, z1]);
      ctx.stroke();
      return;
    }
    ctx.strokeStyle = LINE;
    seg([x1, y0, 0], [x1, y1, 0]);
    seg([x0, y1, 0], [x1, y1, 0]);
    seg([x1, y0, 0], [x1, y0, z1]);
    seg([x1, y1, 0], [x1, y1, z1]);
    seg([x0, y1, 0], [x0, y1, z1]);
    seg([x0, y0, z1], [x1, y0, z1]);
    seg([x1, y0, z1], [x1, y1, z1]);
    seg([x1, y1, z1], [x0, y1, z1]);
    seg([x0, y1, z1], [x0, y0, z1]);
    ctx.stroke();
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [0, z1]) this.handle(X(x, y, z), Y(x, y, z));
  }

  /** A small caps label. Left off on narrow stages unless `always` is set. */
  protected label(text: string, x: number, y: number, align: CanvasTextAlign, color = 'rgba(239,239,239,0.55)', always = false) {
    const { ctx } = this;
    if (this.W < 620 && !always) return;
    ctx.font = '700 10.5px Geist, ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    try {
      (ctx as unknown as { letterSpacing: string }).letterSpacing = '0.2px';
    } catch {}
    ctx.fillText(text, Math.round(x), Math.round(y));
  }

  protected handle(x: number, y: number) {
    const { ctx } = this;
    ctx.fillStyle = '#232323';
    ctx.strokeStyle = 'rgba(239,239,239,0.8)';
    ctx.lineWidth = 1;
    ctx.fillRect(Math.round(x) - 2.5, Math.round(y) - 2.5, 5, 5);
    ctx.strokeRect(Math.round(x) - 2.5, Math.round(y) - 2.5, 5, 5);
  }

  /** The Ergon owl (same drawing as the logo), feet at (fx, fy), looking towards (gx, gy). */
  protected owl(fx: number, fy: number, size: number, gx: number, gy: number) {
    const { ctx } = this;
    const k = size / 80;
    ctx.save();
    ctx.translate(fx - 32 * k, fy - 77 * k);
    ctx.scale(k, k);
    const ell = (cx: number, cy: number, rx: number, ry: number, fill: string) => {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    };
    const dk = '#9c9c9c';
    ctx.fillStyle = dk;
    ctx.fill(OWL.earL);
    ctx.fill(OWL.earR);
    ell(32, 52, 21, 24, '#b5b5b5');
    ell(32, 28, 22, 19, '#c8c8c8');
    ctx.fillStyle = dk;
    ctx.fill(OWL.wingL);
    ctx.fill(OWL.wingR);
    ell(32, 57, 13, 16, '#f4f4f4');
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#b5b5b5';
    ctx.lineWidth = 1.3;
    ctx.stroke(OWL.chev);
    ell(22.5, 28, 9, 9, '#ffffff');
    ell(41.5, 28, 9, 9, '#ffffff');
    // pupils follow the gaze point
    const hx = fx - 0 * k;
    const hy = fy - 49 * k;
    const ang = Math.atan2(gy - hy, gx - hx);
    const px = Math.cos(ang) * 2.6;
    const py = Math.sin(ang) * 2.2;
    for (const cx of [22.5, 41.5]) {
      ell(cx + px, 28 + py, 5.6, 5.6, '#f5a524');
      ell(cx + px, 28 + py, 2.9, 2.9, '#141414');
      ell(cx + px + 1.3, 28 + py - 1.4, 1.1, 1.1, '#ffffff');
    }
    // blink on the scene clock
    const bt = (this.time + 1.1) % 4.6;
    const lid = bt < 0.16 ? Math.sin((bt / 0.16) * Math.PI) : 0;
    if (lid > 0.02) {
      for (const cx of [22.5, 41.5]) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(cx - 10, 18, 20, 20 * lid);
        ctx.clip();
        ell(cx, 28, 9.4, 9.4, '#c8c8c8');
        ctx.restore();
      }
    }
    ctx.strokeStyle = '#5e5e5e';
    ctx.lineWidth = 2.2;
    ctx.stroke(OWL.brow);
    ctx.fillStyle = '#232323';
    ctx.fill(OWL.beak);
    ctx.strokeStyle = '#8a8a8a';
    ctx.lineWidth = 1.8;
    ctx.stroke(OWL.feet);
    ctx.restore();
  }
}

export function iso(x: number, y: number, z = 0): [number, number] {
  return [(x - y) * C, (x + y) * S - z];
}
