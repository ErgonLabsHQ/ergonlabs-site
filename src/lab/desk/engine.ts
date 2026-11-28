// Drawing engine for "The context window". One canvas, an isometric world in the site's hairline style:
// a wireframe box (the window), one small tile per token, and the owl reading them.
//
// The engine is declarative: hand it a Convo with sync() and every tile springs to where it now belongs.
// New tokens drop in, dropped turns are swept off the front edge, folded turns fly into the summary, stored
// turns settle on the tray. All motion runs on a fixed-step clock so a film can be captured frame by frame.

import type { Convo, Msg } from './convo';
import { DT, ease } from '../kit/clock';
import { Scene, TONES, dimmed, iso, C, S, LINE, type Pal } from '../kit/scene';

/** tiles across the window (its depth) */
export const DEPTH = 6;
const FRAME_H = 1.75;
const TILE = 0.8;
const TILE_H = 0.4;

type Tone = 'user' | 'ai' | 'system' | 'fact' | 'summary';
type State = 'live' | 'fall' | 'merge';

interface Ent {
  key: string;
  msg: string;
  idx: number;
  tok: string;
  tone: Tone;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  tx: number;
  ty: number;
  tz: number;
  a: number;
  delay: number;
  state: State;
  stored: boolean;
  col: number;
  hot: number;
}

export interface Hover {
  msg: Msg;
  tok: string;
  x: number;
  y: number;
}

const PAL: Record<Tone, Pal> = TONES;
const PAL_DIM = Object.fromEntries(
  Object.entries(PAL).map(([k, v]) => [k, { top: dimmed(v.top), left: dimmed(v.left), right: dimmed(v.right), line: k === 'system' ? 'rgba(255,255,255,0.3)' : v.line }]),
) as typeof PAL;

export class Desk extends Scene {
  cols = 18;
  ents = new Map<string, Ent>();
  convo: Convo | null = null;
  private look: { x0: number; x1: number; store: boolean } = { x0: 0, x1: 18, store: false };
  private scanAt: { t0: number; dur: number; to: number } | null = null;
  private hoverMsg: string | null = null;
  private showStore = 0;
  private storeOn = false;
  private glow = 0;
  private glowTarget = 0;
  onHover: ((h: Hover | null) => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    super(canvas);
    this.reframe();
  }

  // ---- camera -----------------------------------------------------------------------------------------

  protected reframe() {
    this.frame(this.look.x0, this.look.x1, this.look.store, true);
  }

  setCap(cap: number) {
    this.cols = Math.ceil(cap / DEPTH);
  }

  /** Point the camera at columns x0..x1 of the window (and the store tray when asked). */
  frame(x0: number, x1: number, store = false, snap = false) {
    this.look = { x0, x1, store };
    const pts: [number, number][] = [];
    for (const x of [x0, x1]) for (const y of [0, DEPTH]) for (const z of [0, FRAME_H + 0.2]) pts.push(iso(x, y, z));
    // room for the owl on the far corner
    if (x1 >= this.cols - 0.5) pts.push(iso(this.cols + 1.6, 0, FRAME_H + 3.9), iso(this.cols + 1.8, 0, 0));
    if (store) for (const [x, y] of [[STORE.x - 0.6, STORE.y + STORE.d + 0.4], [STORE.x + STORE.w, STORE.y + STORE.d + 0.6]] as const) pts.push(iso(x, y, 0));
    this.fit(pts, snap);
  }

  // ---- state ------------------------------------------------------------------------------------------

  /** Make the scene match the conversation. Tiles are keyed by message and token, so they move, not redraw. */
  sync(convo: Convo, opts: { instant?: boolean; stagger?: number; wait?: number } = {}) {
    this.convo = convo;
    this.setCap(convo.cap);
    const instant = opts.instant || this.reduce;
    const stagger = opts.stagger ?? 0.032;
    const seen = new Set<string>();
    let slot = 0;
    let fresh = 0;
    const place = (m: Msg, i: number, tx: number, ty: number, tz: number, stored: boolean, col: number) => {
      const key = `${m.id}:${i}`;
      seen.add(key);
      const tone: Tone = m.fact && i >= m.fact[0] && i < m.fact[1] ? 'fact' : m.role === 'summary' ? 'summary' : (m.role as Tone);
      let e = this.ents.get(key);
      if (!e) {
        e = { key, msg: m.id, idx: i, tok: m.toks[i], tone, x: tx, y: ty, z: tz + 4.5, vx: 0, vy: 0, vz: 0, tx, ty, tz, a: 0, delay: (opts.wait ?? 0) + fresh * stagger, state: 'live', stored, col, hot: 0 };
        fresh++;
        this.ents.set(key, e);
      } else if (e.state !== 'live') {
        // coming back (fetched from the store while still leaving)
        e.state = 'live';
        e.delay = 0;
      }
      e.tok = m.toks[i];
      e.tone = tone;
      e.tx = tx;
      e.ty = ty;
      e.tz = tz;
      e.stored = stored;
      e.col = col;
      if (instant) {
        e.x = tx;
        e.y = ty;
        e.z = tz;
        e.a = 1;
        e.delay = 0;
        e.vx = e.vy = e.vz = 0;
      }
    };
    for (const m of convo.window()) {
      for (let i = 0; i < m.toks.length; i++, slot++) {
        const col = Math.floor(slot / DEPTH);
        // columns run back and forth, so neighbouring tokens stay next to each other
        const d = slot % DEPTH;
        place(m, i, col + 0.5, (col % 2 ? DEPTH - 1 - d : d) + 0.5, 0, false, col);
      }
    }
    let k = 0;
    const stored = convo.stored();
    for (const m of stored) {
      for (let i = 0; i < m.toks.length; i++, k++) {
        const per = STORE.nx * STORE.ny;
        place(m, i, STORE.x + 0.5 + (k % STORE.nx) * 0.86, STORE.y + 0.5 + (Math.floor(k / STORE.nx) % STORE.ny) * 0.86, 0.06 + Math.floor(k / per) * (TILE_H + 0.06), true, -1);
      }
    }
    this.storeOn = convo.mode.store || stored.length > 0;
    // whatever is no longer sent leaves the scene
    const sumAt = this.ents.get('sum:0');
    let leaving = 0;
    for (const e of this.ents.values()) {
      if (seen.has(e.key) || e.state !== 'live') continue;
      if (instant) {
        this.ents.delete(e.key);
        continue;
      }
      const m = convo.msgs.find((x) => x.id === e.msg);
      if (m?.where === 'folded' && sumAt) {
        e.state = 'merge';
        e.tx = sumAt.tx + 0.4;
        e.ty = DEPTH / 2;
        e.tz = 0.3;
        e.delay = leaving * 0.008;
      } else {
        e.state = 'fall';
        e.delay = leaving * 0.022;
        e.vx = 0;
        e.vy = 0;
        e.vz = 0;
      }
      leaving++;
    }
  }

  /** The model reads the whole window from the start: a sweep across every tile. Resolves when it ends. */
  scan(dur = 1.1): number {
    const to = Math.ceil((this.convo?.used() ?? 0) / DEPTH) + 0.5;
    if (this.reduce) return 0;
    this.scanAt = { t0: this.time, dur, to };
    return dur;
  }

  cancel() {
    super.cancel();
    this.scanAt = null;
  }
  /** tint the fact tiles' surroundings when the story points at them */
  setGlow(on: boolean) {
    this.glowTarget = on ? 1 : 0;
  }

  // ---- clock ------------------------------------------------------------------------------------------

  protected advance() {
    this.showStore += ((this.storeOn ? 1 : 0) - this.showStore) * Math.min(1, DT * 5);
    this.glow += (this.glowTarget - this.glow) * Math.min(1, DT * 4);
    if (this.scanAt && this.time > this.scanAt.t0 + this.scanAt.dur + 0.4) this.scanAt = null;

    for (const e of this.ents.values()) {
      if (e.delay > 0) {
        e.delay -= DT;
        continue;
      }
      if (e.state === 'live') {
        const k = 150;
        const c = 19;
        e.vx += ((e.tx - e.x) * k - e.vx * c) * DT;
        e.vy += ((e.ty - e.y) * k - e.vy * c) * DT;
        e.vz += ((e.tz - e.z) * k - e.vz * c) * DT;
        e.x += e.vx * DT;
        e.y += e.vy * DT;
        e.z += e.vz * DT;
        e.a += (1 - e.a) * Math.min(1, DT * 9);
      } else if (e.state === 'fall') {
        // swept off the front edge of the window, then gravity
        if (e.y < DEPTH + 0.7) e.vy += 34 * DT;
        else e.vz -= 30 * DT;
        e.vy *= 0.985;
        e.y += e.vy * DT;
        e.z += e.vz * DT;
        if (e.z < -3) e.a -= DT * 2.2;
        if (e.a <= 0 || e.z < -16) this.ents.delete(e.key);
      } else {
        e.x += (e.tx - e.x) * Math.min(1, DT * 7);
        e.y += (e.ty - e.y) * Math.min(1, DT * 7);
        e.z += (e.tz - e.z) * Math.min(1, DT * 7);
        if (Math.abs(e.tx - e.x) < 0.9) e.a -= DT * 5;
        if (e.a <= 0) this.ents.delete(e.key);
      }
    }
  }

  // ---- drawing ---------------------------------------------------------------------------------------

  draw() {
    const { ctx } = this;
    const pen = this.begin();
    const { X, Y, poly, seg, u, ox, oy } = pen;
    const cols = this.cols;

    // floor grid, fading out with distance from the window
    this.grid(pen, -9, cols + 9, -8, DEPTH + 12, cols / 2, DEPTH / 2, cols * 0.62 + 6);

    // the window's floor and its slot marks
    poly([[0, 0, 0], [cols, 0, 0], [cols, DEPTH, 0], [0, DEPTH, 0]]);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    const used = this.convo ? this.convo.used() : 0;
    for (let s = used; s < cols * DEPTH; s++) {
      const sc = Math.floor(s / DEPTH);
      const cx = sc + 0.5;
      const cy = (sc % 2 ? DEPTH - 1 - (s % DEPTH) : s % DEPTH) + 0.5;
      ctx.fillRect(X(cx, cy) - 1, Y(cx, cy) - 1, 2, 2);
    }

    // back edges of the frame
    const line = LINE;
    this.wire(pen, 0, cols, 0, DEPTH, FRAME_H, 'back');

    // store tray
    if (this.showStore > 0.01) {
      ctx.globalAlpha = this.showStore;
      const s = STORE;
      poly([[s.x, s.y, 0], [s.x + s.w, s.y, 0], [s.x + s.w, s.y + s.d, 0], [s.x, s.y + s.d, 0]]);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fill();
      ctx.strokeStyle = line;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const [x, y] of [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.d], [s.x, s.y + s.d]]) this.handle(X(x, y), Y(x, y));
      this.label('STORE', X(s.x, s.y + s.d) - 8, Y(s.x, s.y + s.d) + 20, 'right');
      ctx.globalAlpha = 1;
    }

    // hover: find the tile under the pointer
    let hover: Ent | null = null;
    if (this.pointer) {
      const px = (this.pointer.x - ox) / u;
      const py = (this.pointer.y - oy) / u;
      let best = 0.5;
      for (const e of this.ents.values()) {
        if (e.state !== 'live' || e.a < 0.5) continue;
        const z = e.z + TILE_H;
        const wx = (px / C + (py + z) / S) / 2;
        const wy = ((py + z) / S - px / C) / 2;
        const d = Math.max(Math.abs(wx - e.x), Math.abs(wy - e.y));
        if (d < best) {
          best = d;
          hover = e;
        }
      }
    }
    const hm = hover ? hover.msg : null;
    if (hm !== this.hoverMsg || hover) {
      this.hoverMsg = hm;
      const m = hover && this.convo ? [...this.convo.msgs, ...(this.convo.summary ? [this.convo.summary] : [])].find((x) => x.id === hover!.msg) : null;
      this.onHover?.(m && hover ? { msg: m, tok: hover.tok, x: X(hover.x, hover.y, hover.z + TILE_H), y: Y(hover.x, hover.y, hover.z + TILE_H) } : null);
    }

    // tiles, far to near
    const list = [...this.ents.values()].filter((e) => e.delay <= 0 && e.a > 0.01);
    list.sort((a, b) => a.x + a.y + a.z * 0.01 - (b.x + b.y + b.z * 0.01));
    const scan = this.scanAt;
    const sx = scan ? ease(Math.min(1, (this.time - scan.t0) / scan.dur)) * (scan.to + 1.5) - 1 : -99;
    const h = TILE / 2;
    for (const e of list) {
      const pal = (e.stored ? PAL_DIM : PAL)[e.tone];
      let lift = this.reduce || e.stored ? 0 : Math.sin(this.time * 1.5 - e.x * 0.42 - e.y * 0.2) * 0.034;
      if (scan && !e.stored) {
        const d = (e.x - sx) / 1.25;
        lift += Math.exp(-d * d) * 0.5;
      }
      e.hot += ((hm === e.msg ? 1 : 0) - e.hot) * 0.25;
      lift += e.hot * 0.22;
      const z0 = e.z + lift;
      const z1 = z0 + TILE_H;
      const x0 = e.x - h;
      const x1 = e.x + h;
      const y0 = e.y - h;
      const y1 = e.y + h;
      ctx.globalAlpha = Math.max(0, Math.min(1, e.a));
      this.block(pen, x0, x1, y0, y1, z0, z1, pal);
      if (e.tone === 'summary') {
        // a summary tile carries a small inset mark: it stands for several turns
        const q = h * 0.42;
        poly([[e.x - q, e.y - q, z1], [e.x + q, e.y - q, z1], [e.x + q, e.y + q, z1], [e.x - q, e.y + q, z1]]);
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // the reading sweep: a thin upright sheet moving along the window
    if (scan && sx > -0.5 && sx < scan.to + 0.6) {
      const g = ctx.createLinearGradient(X(sx, 0, 0), Y(sx, 0, 0), X(sx, 0, FRAME_H), Y(sx, 0, FRAME_H));
      g.addColorStop(0, 'rgba(245,165,36,0.30)');
      g.addColorStop(1, 'rgba(245,165,36,0.02)');
      poly([[sx, 0, 0], [sx, DEPTH, 0], [sx, DEPTH, FRAME_H], [sx, 0, FRAME_H]]);
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(245,165,36,0.85)';
      ctx.beginPath();
      seg([sx, 0, 0.02], [sx, DEPTH, 0.02]);
      ctx.stroke();
    }

    // front edges of the frame, then its square handles
    this.wire(pen, 0, cols, 0, DEPTH, FRAME_H, 'front');
    this.label('CONTEXT WINDOW', X(0, DEPTH, FRAME_H) - 10, Y(0, DEPTH, FRAME_H) - 10, 'right');

    // the owl, perched on the far top corner, watching what it is given
    const perch: [number, number, number] = [cols, 0, FRAME_H];
    const size = Math.max(44, u * 3);
    const gazeX = scan ? Math.max(0, Math.min(sx, scan.to)) : Math.max(0.5, used / DEPTH - 0.5);
    this.owl(X(...perch), Y(...perch) + 1, size, X(gazeX, DEPTH / 2, 0.4), Y(gazeX, DEPTH / 2, 0.4));

    this.onFrame?.();
  }

  /** css px of the owl's head, for the speech bubble */
  owlHead(): [number, number] {
    const [x, y] = this.project(this.cols, 0, FRAME_H);
    const size = Math.max(44, this.cam.z * 3);
    return [x, y - size];
  }
  /** css px of the middle of a message's tiles (null when it is not in the scene) */
  msgAnchor(id: string): [number, number] | null {
    let n = 0;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (const e of this.ents.values()) {
      if (e.msg !== id || e.state !== 'live' || e.delay > 0) continue;
      sx += e.x;
      sy += e.y;
      sz += e.z;
      n++;
    }
    return n ? this.project(sx / n, sy / n, sz / n + TILE_H) : null;
  }
  /** css px of the fact tiles (the amber ones), wherever they are */
  factAnchor(): [number, number] | null {
    let n = 0;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (const e of this.ents.values()) {
      if (e.tone !== 'fact' || e.state !== 'live' || e.delay > 0) continue;
      sx += e.x;
      sy += e.y;
      sz += e.z;
      n++;
    }
    return n ? this.project(sx / n, sy / n, sz / n + TILE_H) : null;
  }
}

/** where the store tray sits: in front of the window's old end */
export const STORE = { x: 0.5, y: DEPTH + 3.2, w: 6.3, d: 4.6, nx: 7, ny: 5 };
