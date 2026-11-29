// Page behaviour for /lab/motion. A gallery, not a pinned stage: each exhibit is one canvas that draws a curve
// on graph paper on the left and the thing that curve moves on the right, with ghosts showing where it was at
// even steps of time. Exhibits loop while on screen; moving the pointer across one drags time by hand.
// Everything runs on the lab clock (kit/clock.ts), so a capture is the same on every run.
import { Clock, DT, clamp, lerp } from '../kit/clock';
import { $, $$, FILM, runWhileVisible } from '../kit/story';
import { filmRig } from '../kit/film';

const INK = '#111318';
const BLUE = '#2340e8';
const GREY = '#a4a8b3';
const MONO = '"Geist Mono", ui-monospace, monospace';

// ---- curves ----------------------------------------------------------------------------------------------

type Fn = (t: number) => number;
const linear: Fn = (t) => t;
const easeOut: Fn = (t) => 1 - Math.pow(1 - t, 3);
const easeIn: Fn = (t) => t * t * t;
/** eases out and goes `s` past the end before settling (the "back" curve) */
const back = (s: number): Fn => (t) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
/** CSS cubic-bezier(x1, y1, x2, y2) as a function of time */
function bezier(x1: number, y1: number, x2: number, y2: number): Fn {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  return (x) => {
    // find the curve parameter whose x is the time we want, then read its y
    let t = x;
    for (let i = 0; i < 6; i++) {
      const err = ((ax * t + bx) * t + cx) * t - x;
      const d = (3 * ax * t + 2 * bx) * t + cx;
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    t = clamp(t);
    return ((ay * t + by) * t + cy) * t;
  };
}

// ---- one exhibit --------------------------------------------------------------------------------------------

class Exhibit extends Clock {
  ctx: CanvasRenderingContext2D;
  w = 1;
  h = 1;
  /** pointer position over the canvas, null when it is elsewhere */
  pointer: { x: number; y: number } | null = null;
  paint: (e: Exhibit) => void = () => {};
  tick: (e: Exhibit) => void = () => {};

  constructor(public canvas: HTMLCanvasElement) {
    super();
    this.ctx = canvas.getContext('2d')!;
    this.size();
    addEventListener('resize', () => this.size());
    canvas.addEventListener('pointermove', (ev) => {
      const r = canvas.getBoundingClientRect();
      this.pointer = { x: ev.clientX - r.left, y: ev.clientY - r.top };
    });
    canvas.addEventListener('pointerleave', () => (this.pointer = null));
    // a film steps every exhibit itself, one video frame at a time
    if (!FILM) runWhileVisible(canvas, this);
  }
  size() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }
  protected update() {
    this.tick(this);
  }
  draw() {
    this.ctx.clearRect(0, 0, this.w, this.h);
    this.paint(this);
  }

  // layout: a square graph on the left, the track to its right (stacked on a narrow canvas)
  get narrow() {
    return this.w < 520;
  }
  get g() {
    const s = this.narrow ? Math.min(this.w - 48, this.h * 0.42) : this.h - 56;
    return { x: 30, y: this.narrow ? 18 : 22, s };
  }
  get track() {
    const g = this.g;
    return this.narrow ? { x0: 30, x1: this.w - 34, y0: g.y + g.s + 34, y1: this.h - 16 } : { x0: g.x + g.s + 54, x1: this.w - 36, y0: 22, y1: this.h - 22 };
  }
  /**
   * Progress 0..1 of a move that loops: rest, move for `dur` seconds, rest, again. While the pointer is over
   * the track it is the pointer's position instead.
   */
  loop(dur: number, before = 0.45, after = 1.0) {
    const tr = this.track;
    if (this.pointer && this.pointer.x >= tr.x0 - 20) return clamp((this.pointer.x - tr.x0) / (tr.x1 - tr.x0));
    const t = this.time % (before + dur + after);
    return clamp((t - before) / dur);
  }

  text(s: string, x: number, y: number, color = GREY, align: CanvasTextAlign = 'left', size = 10.5) {
    const { ctx } = this;
    ctx.font = `500 ${size}px ${MONO}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
  }

  /** Graph paper with one or more curves, and a dot on each at time u. */
  graph(curves: { f: Fn; color: string; from?: number; to?: number; u?: number }[], u: number) {
    const { ctx } = this;
    const { x, y, s } = this.g;
    // leave headroom so a curve that overshoots stays on the paper
    const top = 0.22;
    const Y = (v: number) => y + s - v * s * (1 - top);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(17,19,24,0.07)';
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      ctx.moveTo(x + (s * i) / 8, y);
      ctx.lineTo(x + (s * i) / 8, y + s);
      ctx.moveTo(x, y + (s * i) / 8);
      ctx.lineTo(x + s, y + (s * i) / 8);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(17,19,24,0.55)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + s);
    ctx.lineTo(x + s, y + s);
    ctx.stroke();
    // where "arrived" is
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(17,19,24,0.3)';
    ctx.beginPath();
    ctx.moveTo(x, Y(1));
    ctx.lineTo(x + s, Y(1));
    ctx.stroke();
    ctx.setLineDash([]);
    for (const c of curves) {
      const a = c.from ?? 0;
      const b = c.to ?? 1;
      ctx.strokeStyle = c.color;
      ctx.lineWidth = c.color === GREY ? 1.5 : 2.5;
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const t = i / 60;
        const px = x + lerp(a, b, t) * s;
        if (i) ctx.lineTo(px, Y(c.f(t)));
        else ctx.moveTo(px, Y(c.f(t)));
      }
      ctx.stroke();
      const cu = c.u ?? u;
      if (cu > 0 && cu <= 1) {
        ctx.fillStyle = c.color;
        ctx.fillRect(x + lerp(a, b, cu) * s - 4, Y(c.f(cu)) - 4, 8, 8);
      }
    }
    ctx.lineWidth = 1;
    this.text('time', x + s, y + s + 16, GREY, 'right');
    this.text('distance', x, y - 6, GREY);
  }

  /** A rail with a square on it at f(u), and faint squares where it was at even steps of time. */
  rail(y: number, f: Fn, u: number, color: string, label = '', span = 1, size = 22) {
    const { ctx } = this;
    const tr = this.track;
    const x0 = tr.x0 + size / 2;
    const x1 = lerp(x0, tr.x1 - size / 2, span);
    ctx.strokeStyle = 'rgba(17,19,24,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tr.x0, y);
    ctx.lineTo(x1 + size / 2, y);
    ctx.stroke();
    const n = 14;
    ctx.fillStyle = color;
    for (let i = 0; i <= n; i++) {
      if (i / n > u) break;
      ctx.globalAlpha = 0.14;
      ctx.fillRect(lerp(x0, x1, f(i / n)) - size / 2, y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
    ctx.fillRect(lerp(x0, x1, f(u)) - size / 2, y - size / 2, size, size);
    if (label) this.text(label, tr.x0, y - size / 2 - 8, color === GREY ? '#7d818c' : color);
  }
}

// ---------------------------------------------------------------------------------------------------------

function knob(name: string, show: (v: number) => string) {
  const input = $<HTMLInputElement>(`[data-knob="${name}"]`);
  const out = $(`[data-knob-out="${name}"]`);
  const read = () => {
    const v = input ? +input.value : 0;
    if (out) out.textContent = show(v);
    return v;
  };
  let v = read();
  input?.addEventListener('input', () => (v = read()));
  return () => v;
}
/** A two-way button group: returns the chosen value. */
function choice(name: string) {
  const btns = $$<HTMLButtonElement>(`[data-pick="${name}"]`);
  let v = btns.find((b) => b.getAttribute('aria-checked') === 'true')?.value ?? btns[0]?.value ?? '';
  btns.forEach((b) =>
    b.addEventListener('click', () => {
      v = b.value;
      btns.forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    }),
  );
  return () => v;
}
const ms = (s: number) => `${Math.round(s * 1000)} ms`;

const all: Exhibit[] = [];
function make(id: string) {
  const c = $<HTMLCanvasElement>(`[data-exhibit="${id}"]`);
  if (!c) return null;
  const e = new Exhibit(c);
  all.push(e);
  return e;
}

function initExhibits() {
  // the opening: a row of squares passing a wave along, each a beat behind the last
  const hero = make('hero');
  if (hero) {
    hero.paint = (e) => {
      const n = e.w < 520 ? 9 : 15;
      const gap = e.w / (n + 1);
      const s = Math.min(26, gap * 0.5);
      for (let i = 0; i < n; i++) {
        const t = (e.time * 0.55 - i * 0.06) % 1.6;
        const k = t < 0 ? 0 : t < 0.5 ? easeOut(t / 0.5) : t < 1 ? 1 - easeIn((t - 0.5) / 0.5) : 0;
        const y = e.h * 0.7 - k * e.h * 0.46;
        e.ctx.fillStyle = BLUE;
        e.ctx.globalAlpha = 0.16;
        e.ctx.fillRect(gap * (i + 1) - s / 2, e.h * 0.7 - s / 2, s, s);
        e.ctx.globalAlpha = 1;
        e.ctx.fillRect(gap * (i + 1) - s / 2, y - s / 2, s, s);
      }
    };
  }

  // 1. the curve: same time, constant speed against one that settles
  const a = make('curve');
  if (a) {
    a.paint = (e) => {
      const u = e.loop(0.9);
      const tr = e.track;
      e.graph([{ f: linear, color: GREY }, { f: easeOut, color: BLUE }], u);
      e.rail(lerp(tr.y0, tr.y1, 0.32), linear, u, GREY, 'linear');
      e.rail(lerp(tr.y0, tr.y1, 0.76), easeOut, u, BLUE, 'ease-out');
    };
  }

  // 2. in and out: a panel arrives slowing down and leaves speeding up
  const b = make('inout');
  if (b) {
    const swap = choice('inout');
    b.paint = (e) => {
      const wrong = swap() === 'swap';
      const fin = wrong ? easeIn : easeOut;
      const fout = wrong ? easeOut : easeIn;
      const tr = e.track;
      const T = [0.4, 0.5, 0.9, 0.5, 0.7];
      const total = T.reduce((x, y) => x + y, 0);
      const t = e.pointer && e.pointer.x >= tr.x0 - 20 ? clamp((e.pointer.x - tr.x0) / (tr.x1 - tr.x0)) * total : e.time % total;
      const uin = clamp((t - T[0]) / T[1]);
      const uout = clamp((t - T[0] - T[1] - T[2]) / T[3]);
      e.graph(
        [
          { f: fin, color: BLUE, from: 0, to: 0.46, u: uin < 1 ? uin : 0 },
          { f: (x) => 1 - fout(x), color: INK, from: 0.54, to: 1, u: uout > 0 && uout < 1 ? uout : 0 },
        ],
        0,
      );
      const { ctx } = e;
      const mid = (tr.x0 + tr.x1) / 2;
      const cy = (tr.y0 + tr.y1) / 2;
      const pw = Math.min(150, (tr.x1 - tr.x0) * 0.42);
      const ph = Math.min(92, (tr.y1 - tr.y0) * 0.6);
      const x = lerp(tr.x1 + pw, mid, fin(uin)) - fout(uout) * (mid - tr.x0 + pw);
      ctx.save();
      ctx.beginPath();
      ctx.rect(tr.x0 - 6, tr.y0, tr.x1 - tr.x0 + 12, tr.y1 - tr.y0);
      ctx.clip();
      ctx.strokeStyle = 'rgba(17,19,24,0.16)';
      ctx.strokeRect(tr.x0 + 0.5, cy - ph / 2 - 14.5, tr.x1 - tr.x0 - 1, ph + 29);
      ctx.fillStyle = uout > 0 ? INK : BLUE;
      ctx.fillRect(x - pw / 2, cy - ph / 2, pw, ph);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(x - pw / 2 + 12, cy - ph / 2 + 14, pw * 0.5, 6);
      ctx.fillRect(x - pw / 2 + 12, cy - ph / 2 + 28, pw * 0.72, 4);
      ctx.fillRect(x - pw / 2 + 12, cy - ph / 2 + 38, pw * 0.6, 4);
      ctx.restore();
      e.text(wrong ? 'in: ease-in' : 'in: ease-out', e.g.x + 6, e.g.y + e.g.s - 8, BLUE);
      e.text(wrong ? 'out: ease-out' : 'out: ease-in', e.g.x + e.g.s - 6, e.g.y + e.g.s - 8, INK, 'right');
    };
  }

  // 3. duration: three distances, one time or a time each
  const c = make('distance');
  if (c) {
    const mode = choice('distance');
    c.paint = (e) => {
      const same = mode() === 'same';
      const spans = [0.18, 0.52, 1];
      const durs = spans.map((s) => (same ? 0.3 : 0.16 + s * 0.34));
      const tr = e.track;
      const total = 0.45 + Math.max(...durs) + 1.0;
      const hand = e.pointer && e.pointer.x >= tr.x0 - 20 ? clamp((e.pointer.x - tr.x0) / (tr.x1 - tr.x0)) * Math.max(...durs) : null;
      const t = hand ?? clamp(((e.time % total) - 0.45) / 1, 0, 9);
      e.graph(durs.map((d, i) => ({ f: easeOut, color: i === 2 ? BLUE : GREY, from: 0, to: d / 0.6, u: clamp(t / d) })), 0);
      spans.forEach((s, i) => e.rail(lerp(tr.y0, tr.y1, 0.22 + i * 0.3), easeOut, clamp(t / durs[i]), i === 2 ? BLUE : INK, ms(durs[i]), s, 20));
    };
  }

  // 4. a spring: no duration, only how stiff it is and how fast it calms down
  const d = make('spring');
  if (d) {
    const stiff = knob('stiff', (v) => v.toFixed(0));
    const damp = knob('damp', (v) => v.toFixed(0));
    let x = 0;
    let v = 0;
    let target = 1;
    let since = 0;
    const trace: number[] = [];
    d.canvas.addEventListener('pointerdown', (ev) => {
      const r = d.canvas.getBoundingClientRect();
      const tr = d.track;
      target = clamp((ev.clientX - r.left - tr.x0 - 11) / (tr.x1 - tr.x0 - 22));
      since = 0;
    });
    d.tick = () => {
      v += ((target - x) * stiff() - v * damp()) * DT;
      x += v * DT;
      since += DT;
      // left alone, it hops to the other end every so often
      if (since > 2.6 && Math.abs(v) < 0.002) {
        target = target > 0.5 ? 0.08 : 0.92;
        since = 0;
      }
      trace.push(x);
      if (trace.length > 150) trace.shift();
    };
    d.paint = (e) => {
      const { ctx } = e;
      const { x: gx, y: gy, s } = e.g;
      e.graph([], 0);
      // the last two and a half seconds of where it was
      ctx.strokeStyle = BLUE;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      trace.forEach((p, i) => {
        const px = gx + (i / 149) * s;
        const py = gy + s - p * s * 0.78;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      });
      ctx.stroke();
      const tr = e.track;
      const y = (tr.y0 + tr.y1) / 2;
      const X = (p: number) => lerp(tr.x0 + 11, tr.x1 - 11, p);
      ctx.strokeStyle = 'rgba(17,19,24,0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(tr.x0, y);
      ctx.lineTo(tr.x1, y);
      ctx.stroke();
      // the target, then the square chasing it
      ctx.strokeStyle = INK;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(X(target) - 14.5, y - 14.5, 29, 29);
      ctx.setLineDash([]);
      ctx.fillStyle = BLUE;
      ctx.fillRect(X(x) - 11, y - 11, 22, 22);
      e.text('click the track to move the target', tr.x0, y - 30, '#7d818c');
    };
  }

  // 5. stagger: rows arriving one after another
  const s5 = make('stagger');
  if (s5) {
    const gap = knob('stagger', (v) => `${v.toFixed(0)} ms`);
    s5.paint = (e) => {
      const n = 6;
      const dur = 0.36;
      const st = gap() / 1000;
      const tr = e.track;
      const total = 0.45 + dur + st * (n - 1) + 1.0;
      const hand = e.pointer && e.pointer.x >= tr.x0 - 20 ? clamp((e.pointer.x - tr.x0) / (tr.x1 - tr.x0)) * (dur + st * (n - 1)) : null;
      const t = hand ?? (e.time % total) - 0.45;
      const span = dur + st * (n - 1);
      e.graph(Array.from({ length: n }, (_, i) => ({ f: easeOut, color: i === 0 ? BLUE : GREY, from: (i * st) / span, to: (i * st + dur) / span, u: clamp((t - i * st) / dur) })), 0);
      const { ctx } = e;
      const rh = Math.min(22, (tr.y1 - tr.y0) / n - 8);
      for (let i = 0; i < n; i++) {
        const k = easeOut(clamp((t - i * st) / dur));
        const y = tr.y0 + 10 + i * (rh + 8);
        ctx.globalAlpha = k;
        ctx.fillStyle = i === 0 ? BLUE : INK;
        ctx.fillRect(tr.x0 + (1 - k) * 36, y, (tr.x1 - tr.x0) * (0.9 - (i % 3) * 0.14), rh);
        ctx.globalAlpha = 1;
      }
    };
  }

  // 6. overshoot: a little past, then back
  const o = make('overshoot');
  if (o) {
    const amount = knob('over', (v) => (v / 10).toFixed(1));
    o.paint = (e) => {
      // the "back" curve's one constant. 1.70158 is the usual value and goes 10% past; the picture
      // measures how far this one goes and says so
      const s = (amount() / 10) * 1.70158;
      const f = back(s);
      const u = e.loop(0.5, 0.45, 1.1);
      e.graph([{ f, color: BLUE }], u);
      const { ctx } = e;
      const tr = e.track;
      const cx = (tr.x0 + tr.x1) / 2;
      const cy = (tr.y0 + tr.y1) / 2;
      const full = Math.min(tr.x1 - tr.x0, tr.y1 - tr.y0) * 0.46;
      ctx.strokeStyle = 'rgba(17,19,24,0.3)';
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(cx - full / 2 + 0.5, cy - full / 2 + 0.5, full - 1, full - 1);
      ctx.setLineDash([]);
      const size = Math.max(0, full * f(u));
      ctx.fillStyle = BLUE;
      ctx.fillRect(cx - size / 2, cy - size / 2, size, size);
      let peak = 0;
      for (let i = 0; i <= 100; i++) peak = Math.max(peak, f(i / 100));
      e.text(`goes ${Math.round((peak - 1) * 100)}% past`, tr.x0, tr.y0 + 12, '#7d818c');
    };
  }

  // 7. less motion: the same change as travel, or as a fade
  const r = make('reduce');
  if (r) {
    const mode = choice('reduce');
    r.paint = (e) => {
      const fade = mode() === 'fade';
      const u = e.loop(fade ? 0.2 : 0.5, 0.45, 1.2);
      e.graph([{ f: fade ? linear : easeOut, color: BLUE }], u);
      const { ctx } = e;
      const tr = e.track;
      const cy = (tr.y0 + tr.y1) / 2;
      const pw = Math.min(170, (tr.x1 - tr.x0) * 0.5);
      const ph = Math.min(96, (tr.y1 - tr.y0) * 0.62);
      const end = tr.x1 - pw - 8;
      const x = fade ? end : lerp(tr.x0, end, easeOut(u));
      ctx.globalAlpha = fade ? u : 1;
      ctx.fillStyle = BLUE;
      ctx.fillRect(x, cy - ph / 2, pw, ph);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(17,19,24,0.3)';
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(end + 0.5, cy - ph / 2 + 0.5, pw - 1, ph - 1);
      ctx.setLineDash([]);
      e.text(fade ? 'fades in where it belongs' : 'travels across the screen', tr.x0, tr.y0 + 12, '#7d818c');
    };
  }
}

// ---------------------------------------------------------------------------------------------------------
// The bench: drag the two handles of a cubic-bezier, set a time, read the numbers off

function initBench() {
  const e = make('bench');
  const code = $('[data-bench-code]');
  if (!e) return;
  const dur = knob('dur', (v) => `${v.toFixed(0)} ms`);
  let p = [0.2, 0.8, 0.2, 1];
  let grab = -1;
  const top = 0.22;
  const geo = () => {
    const { x, y, s } = e.g;
    return { x, y, s, X: (v: number) => x + v * s, Y: (v: number) => y + s - v * s * (1 - top) };
  };
  const show = () => {
    if (code) code.textContent = `transition: transform ${dur().toFixed(0)}ms cubic-bezier(${p.map((v) => v.toFixed(2)).join(', ')});`;
  };
  const pos = (ev: PointerEvent) => {
    const r = e.canvas.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  };
  e.canvas.addEventListener('pointerdown', (ev) => {
    const g = geo();
    const m = pos(ev);
    const d = [0, 1].map((i) => Math.hypot(m.x - g.X(p[i * 2]), m.y - g.Y(p[i * 2 + 1])));
    grab = d[0] < d[1] ? 0 : 1;
    if (Math.min(...d) > 44) grab = -1;
    else e.canvas.setPointerCapture(ev.pointerId);
  });
  e.canvas.addEventListener('pointermove', (ev) => {
    if (grab < 0) return;
    const g = geo();
    const m = pos(ev);
    p[grab * 2] = clamp((m.x - g.x) / g.s);
    p[grab * 2 + 1] = clamp((g.y + g.s - m.y) / (g.s * (1 - top)), -0.2, 1.25);
    show();
  });
  const drop = () => (grab = -1);
  e.canvas.addEventListener('pointerup', drop);
  e.canvas.addEventListener('pointercancel', drop);
  $$<HTMLButtonElement>('[data-preset]').forEach((b) =>
    b.addEventListener('click', () => {
      p = b.value.split(',').map(Number);
      show();
    }),
  );
  $('[data-knob="dur"]')?.addEventListener('input', show);
  show();
  e.paint = (ex) => {
    const f = bezier(p[0], p[1], p[2], p[3]);
    const d = dur() / 1000;
    const total = 0.4 + d + 0.9;
    const u = grab >= 0 ? 1 : clamp(((ex.time % total) - 0.4) / d);
    ex.graph([{ f: linear, color: 'rgba(17,19,24,0.18)' }, { f, color: BLUE }], u);
    const { ctx } = ex;
    const g = geo();
    // the two handles and their arms
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(g.X(0), g.Y(0));
    ctx.lineTo(g.X(p[0]), g.Y(p[1]));
    ctx.moveTo(g.X(1), g.Y(1));
    ctx.lineTo(g.X(p[2]), g.Y(p[3]));
    ctx.stroke();
    for (const i of [0, 1]) {
      ctx.fillStyle = grab === i ? BLUE : '#fff';
      ctx.fillRect(g.X(p[i * 2]) - 7, g.Y(p[i * 2 + 1]) - 7, 14, 14);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.strokeRect(g.X(p[i * 2]) - 7, g.Y(p[i * 2 + 1]) - 7, 14, 14);
    }
    ctx.lineWidth = 1;
    const tr = ex.track;
    ex.rail((tr.y0 + tr.y1) / 2, f, u, BLUE, 'your curve', 1, 26);
  };
}

// Film: one exhibit fills the frame at a time. Cues: ['show', n] puts up the opening (0), exhibit n (1 to 7) or
// the closing card (8); ['pick', name, value] presses one of an exhibit's two-way switches.
function initFilm() {
  const shots = [$('.mo-hero'), ...$$('.mo-ex')];
  const master = {
    time: 0,
    step() {
      this.time += DT;
      all.forEach((e) => e.step());
    },
    draw() {
      all.forEach((e) => e.draw());
    },
  };
  filmRig(master as unknown as Clock, (c) => {
    if (c[1] === 'show') {
      shots.forEach((el, i) => el?.classList.toggle('film-on', i === c[2]));
      document.documentElement.classList.toggle('film-end', c[2] === shots.length);
      all.forEach((e) => {
        e.time = 0;
        e.size();
      });
    } else if (c[1] === 'pick') {
      $<HTMLButtonElement>(`[data-pick="${c[2]}"][value="${c[3]}"]`)?.click();
    }
  });
}

if (FILM) document.documentElement.classList.add('film');
initExhibits();
initBench();
if (FILM) initFilm();
