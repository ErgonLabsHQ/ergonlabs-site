// The arrival page's two layers, on one clock.
//
// The field is a canvas fixed behind the whole page, in the home page's own language turned dark: an isometric
// field of square pillars floating in space, black and white, with slow waves rolling through it. Pillars
// under the pointer rise into a hill, a click sends a ripple out, and the black hole you came past stays in
// the sky, small, the only thing with colour. (User, 2026-11-29: not a garden; like the home page, isometric,
// dark, space, black and white.)
//
// The entrance is a second canvas on top of everything: streaks rushing outwards past a black hole, and a
// burst that wipes the dark layer away from the middle outwards so the field shows through. The burst is also
// what raises the field, from the centre out, and throws the debris that lands on it.

import { Clock, DT } from '../kit/clock';
import { TAU, clamp, lerp, easeOut, easeIn, easeIO, rng, makeStars, stepStars, drawStars, drawHole, type Star } from './fx';

/** seconds: streaks build, then rush harder as the hole swells (T_WARP to T_PULL), then the burst opens the page.
    The streaks only ever fly outwards (user, 2026-11-29: no pulling back in before the burst). */
export const T_WARP = 1.75;
export const T_PULL = 2.3;
export const T_OPEN = 3.2;

const C = Math.cos(Math.PI / 6);
const S = 0.5;
const BG = '#1d1d1d';
/** gap inside each cell, so the pillars stand apart */
const GAP = 0.16;

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  v: number;
}
interface Ripple {
  i: number;
  j: number;
  t0: number;
  amp: number;
}

function fit(canvas: HTMLCanvasElement, cap: number) {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, cap);
  canvas.width = Math.round(Math.max(1, r.width) * dpr);
  canvas.height = Math.round(Math.max(1, r.height) * dpr);
  return { w: Math.max(1, r.width), h: Math.max(1, r.height), dpr };
}

export class World extends Clock {
  private g: CanvasRenderingContext2D;
  private o: CanvasRenderingContext2D;
  W = 1;
  H = 1;
  private dpr = 1;
  private odpr = 1;
  private rnd = rng(7);
  /** pillars along each side of the field */
  private n = 19;
  private cell = 40;
  private ox = 0;
  private oy = 0;
  private bits: Bit[] = [];
  private ripples: Ripple[] = [];
  private stars: Star[] = [];
  private sky: { x: number; y: number; s: number; p: number }[] = [];
  pointer: { x: number; y: number } | null = null;
  /** where the pointer is on the grid, eased, so the hill follows smoothly */
  private hill = { i: -99, j: -99, k: 0 };
  /** 0..1, how far down the page the visitor is */
  scroll = 0;
  /** clock time the entrance started; null when it is not playing */
  private t0: number | null = null;
  /** clock time the field began to rise */
  private woke = -99;
  onIntroEnd: (() => void) | null = null;

  constructor(
    private field: HTMLCanvasElement,
    private over: HTMLCanvasElement,
  ) {
    super();
    this.g = field.getContext('2d')!;
    this.o = over.getContext('2d')!;
    this.resize();
    const small = this.W < 700;
    this.stars = makeStars(small ? 220 : 460, this.rnd);
    this.sky = Array.from({ length: small ? 70 : 170 }, () => ({ x: this.rnd(), y: this.rnd(), s: 0.6 + this.rnd() * 1.3, p: this.rnd() * TAU }));
  }

  resize() {
    // the field redraws a few hundred pillars a frame, so it gets a lower pixel density than the entrance
    const a = fit(this.field, 1.5);
    const b = fit(this.over, 2);
    this.W = a.w;
    this.H = a.h;
    this.dpr = a.dpr;
    this.odpr = b.dpr;
    this.n = this.W < 700 ? 13 : 19;
    // wide enough to run off both sides of the screen, never taller than the lower half
    this.cell = Math.min((this.W * 1.22) / (2 * C * this.n), (this.H * 0.82) / this.n);
  }

  // ---- the grid ----------------------------------------------------------------------------------------

  private place() {
    this.ox = this.W / 2;
    this.oy = this.H * (0.72 + this.scroll * 0.07) - this.n * S * this.cell;
  }
  /** screen position to grid position, on the floor */
  private toGrid(x: number, y: number): [number, number] {
    const px = (x - this.ox) / (C * this.cell);
    const py = (y - this.oy) / (S * this.cell);
    return [(py + px) / 2, (py - px) / 2];
  }

  // ---- things the page asks for ------------------------------------------------------------------------

  /** Play the entrance from the start. */
  play() {
    this.bits = [];
    this.ripples = [];
    this.woke = -99;
    this.t0 = this.time;
    this.over.hidden = false;
  }
  /** Jump to the burst. */
  skip() {
    if (this.t0 !== null && this.time - this.t0 < T_PULL) this.t0 = this.time - T_PULL;
  }
  get playing() {
    return this.t0 !== null;
  }
  /** No entrance: the field already standing (reduced motion, and film stills). */
  settle() {
    this.t0 = null;
    this.over.hidden = true;
    this.woke = this.time - 60;
  }
  /** A ripple from a point on the screen. */
  drop(x: number, y: number, amp = 1.1) {
    this.place();
    const [i, j] = this.toGrid(x, y);
    this.ripples.push({ i: clamp(i, -2, this.n + 2), j: clamp(j, -2, this.n + 2), t0: this.time, amp });
  }
  /** The burst: debris thrown out from the middle of the screen, and one big ripple through the field. */
  private burst() {
    const n = this.W < 700 ? 26 : 60;
    for (let k = 0; k < n; k++) {
      const a = this.rnd() * TAU;
      const v = (300 + this.rnd() * 900) * clamp(this.W / 1300, 0.5, 1.2);
      this.bits.push({ x: this.W / 2, y: this.H / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - 160, spin: this.rnd() * TAU, v: 0.55 + this.rnd() * 0.45 });
    }
    this.ripples.push({ i: this.n / 2, j: this.n / 2, t0: this.time, amp: 1.9 });
  }

  // ---- clock -------------------------------------------------------------------------------------------

  protected update() {
    const { W, H } = this;
    this.place();
    if (this.t0 !== null) {
      const t = this.time - this.t0;
      const speed = t < T_WARP ? lerp(0.25, 4.2, easeIn(t / T_WARP)) : t < T_PULL ? lerp(4.2, 9, easeIn((t - T_WARP) / (T_PULL - T_WARP))) : 0;
      stepStars(this.stars, speed, DT, this.rnd);
      if (this.woke < 0 && t >= T_PULL) {
        this.woke = this.time;
        this.burst();
      }
      if (t >= T_OPEN + 0.5) {
        this.t0 = null;
        this.over.hidden = true;
        this.onIntroEnd?.();
      }
    }
    // debris falls; a piece that lands on the field leaves a small ripple
    const keep: Bit[] = [];
    for (const b of this.bits) {
      b.vy += 900 * DT;
      b.vx *= 0.992;
      b.x += b.vx * DT;
      b.y += b.vy * DT;
      b.spin += DT * 7;
      const [i, j] = this.toGrid(b.x, b.y);
      if (b.vy > 0 && i > 0 && j > 0 && i < this.n && j < this.n) this.ripples.push({ i, j, t0: this.time, amp: 0.45 });
      else if (b.y < H + 40 && b.x > -40 && b.x < W + 40) keep.push(b);
    }
    this.bits = keep;
    this.ripples = this.ripples.filter((r) => this.time - r.t0 < 6);
    if (this.ripples.length > 40) this.ripples.splice(0, this.ripples.length - 40);

    // the hill follows the pointer
    if (this.pointer && !this.reduce) {
      const [i, j] = this.toGrid(this.pointer.x, this.pointer.y);
      const near = i > -3 && j > -3 && i < this.n + 3 && j < this.n + 3;
      if (this.hill.k < 0.02) {
        this.hill.i = i;
        this.hill.j = j;
      }
      this.hill.i += (i - this.hill.i) * Math.min(1, DT * 9);
      this.hill.j += (j - this.hill.j) * Math.min(1, DT * 9);
      this.hill.k += ((near ? 1 : 0) - this.hill.k) * Math.min(1, DT * 5);
    } else this.hill.k += (0 - this.hill.k) * Math.min(1, DT * 5);
  }

  /** How tall the pillar at (i, j) stands right now, in cells. */
  private height(i: number, j: number, t: number) {
    const c = this.n / 2;
    const d = Math.hypot(i + 0.5 - c, j + 0.5 - c);
    // rises from the centre outwards once the burst has happened
    const rise = easeOut(clamp((this.time - this.woke - d * 0.075) / 0.8));
    if (rise <= 0) return 0;
    let h = 0.42 + 0.3 * Math.sin(i * 0.55 + t * 0.9) * Math.sin(j * 0.48 - t * 0.7) + 0.14 * Math.sin((i + j) * 0.33 + t * 0.5);
    h *= 1 + this.scroll * 0.7;
    if (this.hill.k > 0.01) {
      const hd = Math.hypot(i + 0.5 - this.hill.i, j + 0.5 - this.hill.j);
      h += 1.5 * this.hill.k * Math.exp(-(hd * hd) / 5);
    }
    for (const r of this.ripples) {
      const age = this.time - r.t0;
      const rd = Math.hypot(i + 0.5 - r.i, j + 0.5 - r.j) - age * 7;
      h += r.amp * Math.exp(-(rd * rd) / 1.6) * Math.exp(-age * 0.85);
    }
    return Math.max(0.03, h) * rise;
  }

  // ---- drawing -------------------------------------------------------------------------------------------

  draw() {
    this.drawField();
    if (this.t0 !== null) this.drawIntro(this.time - this.t0);
  }

  private drawField() {
    const { g, W, H, dpr, n, cell } = this;
    this.place();
    const t = this.reduce ? 2 : this.time;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = BG;
    g.fillRect(0, 0, W, H);

    // stars, drifting a little against the pointer and the scroll
    const px = this.pointer ? (this.pointer.x / W - 0.5) * -14 : 0;
    const py = this.pointer ? (this.pointer.y / H - 0.5) * -9 : 0;
    g.fillStyle = '#efefef';
    for (const s of this.sky) {
      const y = ((s.y - this.scroll * 0.12 * s.s + 1) % 1) * H * 0.78;
      g.globalAlpha = 0.18 + 0.5 * Math.abs(Math.sin(t * 0.6 + s.p));
      g.fillRect(s.x * W + px * s.s, y + py * s.s, s.s, s.s);
    }
    g.globalAlpha = 1;

    // the black hole you came past, far off now
    const hr = clamp(Math.min(W, H) * 0.038, 16, 40);
    drawHole(g, W * (W < 700 ? 0.78 : 0.8) + px * 2, H * (0.2 - this.scroll * 0.06) + py * 2, hr, t * 0.6, 1, 0.3, 0.92);

    // the field, far corner first
    const X = (i: number, j: number) => this.ox + (i - j) * C * cell;
    const Y = (i: number, j: number, z: number) => this.oy + (i + j) * S * cell - z * cell;
    const c = n / 2;
    g.lineJoin = 'round';
    g.lineWidth = 1;
    const a = GAP / 2;
    const grey = (v: number) => {
      const k = Math.round(v);
      return `rgb(${k},${k},${k})`;
    };
    for (let s = 0; s <= 2 * (n - 1); s++) {
      for (let i = Math.max(0, s - n + 1); i <= Math.min(n - 1, s); i++) {
        const j = s - i;
        const h = this.height(i, j, t);
        if (h <= 0) continue;
        // pillars fade out towards the rim, so the field has no hard edge
        const rim = clamp(1.45 - Math.hypot(i + 0.5 - c, j + 0.5 - c) / (n * 0.44));
        if (rim <= 0.02) continue;
        const v = clamp(h / 1.7);
        const top = lerp(52, 242, Math.pow(v, 1.5));
        const x0 = i + a;
        const x1 = i + 1 - a;
        const y0 = j + a;
        const y1 = j + 1 - a;
        g.globalAlpha = rim;
        g.strokeStyle = `rgba(239,239,239,${(0.2 + v * 0.45).toFixed(3)})`;
        // left face
        g.fillStyle = grey(top * 0.62);
        g.beginPath();
        g.moveTo(X(x0, y1), Y(x0, y1, 0));
        g.lineTo(X(x1, y1), Y(x1, y1, 0));
        g.lineTo(X(x1, y1), Y(x1, y1, h));
        g.lineTo(X(x0, y1), Y(x0, y1, h));
        g.closePath();
        g.fill();
        g.stroke();
        // right face
        g.fillStyle = grey(top * 0.44);
        g.beginPath();
        g.moveTo(X(x1, y0), Y(x1, y0, 0));
        g.lineTo(X(x1, y1), Y(x1, y1, 0));
        g.lineTo(X(x1, y1), Y(x1, y1, h));
        g.lineTo(X(x1, y0), Y(x1, y0, h));
        g.closePath();
        g.fill();
        g.stroke();
        // top
        g.fillStyle = grey(top);
        g.beginPath();
        g.moveTo(X(x0, y0), Y(x0, y0, h));
        g.lineTo(X(x1, y0), Y(x1, y0, h));
        g.lineTo(X(x1, y1), Y(x1, y1, h));
        g.lineTo(X(x0, y1), Y(x0, y1, h));
        g.closePath();
        g.fill();
        g.stroke();
      }
    }
    g.globalAlpha = 1;

    // debris in the air
    for (const b of this.bits) {
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.spin);
      g.fillStyle = grey(b.v * 239);
      g.fillRect(-4, -4, 8, 8);
      g.restore();
    }
  }

  private drawIntro(t: number) {
    const { o, W, H } = this;
    const cx = W / 2;
    const cy = H / 2;
    const reach = Math.hypot(W, H) / 2;
    o.setTransform(this.odpr, 0, 0, this.odpr, 0, 0);
    o.globalCompositeOperation = 'source-over';
    o.clearRect(0, 0, W, H);
    o.fillStyle = '#05080a';
    o.fillRect(0, 0, W, H);

    const base = Math.min(W, H) * 0.075;
    if (t < T_PULL) {
      // `last` runs 0..1 over the final rush before the burst
      const last = t < T_WARP ? 0 : easeIn((t - T_WARP) / (T_PULL - T_WARP));
      const speed = t < T_WARP ? lerp(0.25, 4.2, easeIn(t / T_WARP)) : lerp(4.2, 9, last);
      // a little shake as it builds
      const shake = t < T_WARP ? easeIn(t / T_WARP) * 2.5 : 2.5 + last * 6;
      const jx = Math.sin(t * 71) * shake;
      const jy = Math.cos(t * 83) * shake;
      drawStars(o, cx + jx, cy + jy, reach, this.stars, speed);
      // the hole grows as you fall towards it, and swells faster just before it goes
      const R = t < T_WARP ? base * lerp(0.55, 1.25, easeIO(t / T_WARP)) : base * (1.25 + last * 1.1);
      drawHole(o, cx + jx, cy + jy, R, t, 1 + easeIn(t / T_WARP) * 3 + last * 6, 0.3, clamp(t / 0.35));
      if (t > T_WARP) {
        // light breaks out of the middle and takes over the hole
        o.fillStyle = `rgba(255,241,208,${(last * 0.95).toFixed(3)})`;
        o.beginPath();
        o.arc(cx + jx, cy + jy, R * 1.08 * last, 0, TAU);
        o.fill();
      }
      return;
    }
    // the burst: rub a growing circle out of the dark layer, with a bright edge and rays
    const b = (t - T_PULL) / (T_OPEN - T_PULL);
    const r = easeOut(b) * reach * 1.08;
    const flash = clamp(1 - b * 4);
    if (flash > 0) {
      o.fillStyle = `rgba(255,246,224,${flash.toFixed(3)})`;
      o.fillRect(0, 0, W, H);
    }
    o.strokeStyle = `rgba(255,241,208,${clamp(1.2 - b).toFixed(3)})`;
    o.lineCap = 'round';
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * TAU + (i % 3) * 0.05;
      const r0 = r * (0.92 + (i % 5) * 0.012);
      const r1 = r0 + reach * (0.04 + (i % 7) * 0.012) * (1 - b * 0.5);
      o.lineWidth = 1 + (i % 4);
      o.beginPath();
      o.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      o.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      o.stroke();
    }
    o.globalCompositeOperation = 'destination-out';
    o.fillStyle = '#000';
    o.beginPath();
    o.arc(cx, cy, r, 0, TAU);
    o.fill();
    o.globalCompositeOperation = 'source-over';
    o.strokeStyle = `rgba(245,165,36,${clamp(1 - b).toFixed(3)})`;
    o.lineWidth = lerp(14, 1, clamp(b));
    o.beginPath();
    o.arc(cx, cy, r, 0, TAU);
    o.stroke();
    if (b >= 1) o.clearRect(0, 0, W, H);
  }
}
