// Drawing for "Why the AI quoted the wrong page": a card catalogue. The handbook sits under a paper cutter on
// the left; each cut sends a slip into its own drawer. A question lands beside the owl on top, every drawer
// slides out as far as its slip matches, and the best few slips fly to the reading stand on the right, which
// is all the model gets to read. The slip that holds the answer is amber, so you can see whether it made it.
//
// The picture is a pure function of a View. The page moves it with the scroll in the story and with the
// clock in the sandbox.

import { clamp, lerp, ease } from '../kit/clock';
import { Scene, TONES, LINE, iso, type Pen, type Pal, type P3 } from '../kit/scene';
import type { Result } from './library';

export interface View {
  res: Result;
  /** the sentences a right answer needs: a slip holding one of them is amber */
  needs: number[];
  /** 0..1, the handbook cut into slips and filed */
  cut: number;
  /** 0..1, the question arrives */
  ask: number;
  /** 0..1, the drawers slide out as far as they match */
  open: number;
  /** 0..1, the best slips go to the stand */
  fetch: number;
}

const COLS = 7;
const ROWS = 4;
const CW = 0.7;
const RH = 0.5;
const D = 1.3;
const Z0 = 0.3;
const Z1 = Z0 + ROWS * RH;
const WIDE = COLS * CW;
// the cutter board, in front of the cabinet on the left
const BX0 = 2.3;
const BX1 = 4.1;
const BY0 = 4.0;
const BY1 = 5.2;
// the reading stand
const RX0 = 5.7;
const RX1 = 6.9;
const RY0 = 2.7;
const RY1 = 3.7;
const RZ = 0.8;

const AMBER = '#f5a524';
const OLD: Pal = { top: '#8a8a8a', left: '#6c6c6c', right: '#565656', line: 'rgba(0,0,0,0.5)' };

const seg01 = (v: number, a: number, b: number) => clamp((v - a) / (b - a));
/** when slip j of n sets off for the stand, as a share of the fetch; each flight takes half of it */
export const setsOff = (j: number, n: number) => (n > 1 ? j * Math.min(0.22, 0.5 / (n - 1)) : 0);

export class Cabinet extends Scene {
  view: View | null = null;
  /** called once per clock step, for a page that moves the view over time */
  onStep: (() => void) | null = null;
  protected advance() {
    this.onStep?.();
  }
  protected reframe() {
    this.frame(true);
  }

  /** Point the camera at the cutter, the cabinet and the stand. */
  frame(snap = false) {
    this.fit(
      [iso(BX0, BY1, 0), iso(BX1, BY1 + 0.2, 0), iso(0, 0, Z1 + 1.1), iso(WIDE, 0, Z1 + 1.1), iso(WIDE, 0, 0), iso(0, D + 1.15, Z0), iso(RX1, RY0, 0), iso(RX1, RY1, 0), iso(RX0, RY1, 0)],
      snap,
    );
  }
  /** css px of the owl's head, for the page's speech bubble */
  owlAt(): [number, number] {
    const [x, y] = this.project(WIDE - 0.5, 0.65, Z1);
    return [x, y - this.cam.z * 0.95];
  }
  /** css px box around the cabinet, its owl and the stand, for the card image */
  bounds() {
    const pts = [this.project(0, D + 1.2, 0), this.project(0, 0, Z1 + 1.2), this.project(WIDE, 0, Z1 + 1.2), this.project(RX1, RY0, 0), this.project(RX1, RY1, 0)];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }

  /** the face of drawer i on the front of the cabinet */
  private slot(i: number) {
    const c = i % COLS;
    const r = Math.floor(i / COLS);
    const zt = Z1 - r * RH - 0.06;
    return { x0: c * CW + 0.06, x1: (c + 1) * CW - 0.06, zt, zb: zt - (RH - 0.12) };
  }
  private tone(v: View, i: number): Pal {
    const c = v.res.chunks[i];
    return c.stale ? OLD : c.sents.some((s) => v.needs.includes(s)) ? TONES.fact : TONES.user;
  }

  /** A slip of paper lying flat, centred on (x, y, z). */
  private slip(pen: Pen, x: number, y: number, z: number, pal: Pal, w = 0.5, d = 0.3) {
    const { ctx } = this;
    pen.poly([[x - w / 2, y - d / 2, z], [x + w / 2, y - d / 2, z], [x + w / 2, y + d / 2, z], [x - w / 2, y + d / 2, z]]);
    ctx.closePath();
    ctx.fillStyle = pal.top;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = pal.line;
    ctx.stroke();
    // two lines of "text"
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    pen.seg([x - w / 2 + 0.07, y - 0.05, z], [x + w / 2 - 0.07, y - 0.05, z]);
    pen.seg([x - w / 2 + 0.07, y + 0.05, z], [x + w / 2 - 0.16, y + 0.05, z]);
    ctx.stroke();
  }

  draw() {
    const v = this.view;
    const pen = this.begin();
    if (!v) return;
    const { ctx } = this;
    const { X, Y, poly, seg } = pen;
    const n = v.res.chunks.length;
    this.grid(pen, -6, 11, -4, 8, 2.4, 1.6, 10);

    // ---- the cabinet -----------------------------------------------------------------------------------
    this.block(pen, 0.12, WIDE - 0.12, 0.1, D - 0.1, 0, Z0, TONES.system);
    this.block(pen, 0, WIDE, 0, D, Z0, Z1, TONES.system);
    const filed = (i: number) => seg01(v.cut, (i / n) * 0.7, (i / n) * 0.7 + 0.3) >= 1;
    const out = (i: number) => (v.res.scores[i] > 1e-9 && filed(i) ? ease(v.open) * (0.14 + 1.0 * v.res.scores[i]) : 0);
    const rankOf = (i: number) => v.res.picked.indexOf(i);
    // how far along its flight to the stand each picked slip is
    const flight = (i: number) => (rankOf(i) < 0 ? 0 : seg01(v.fetch, setsOff(rankOf(i), v.res.picked.length), setsOff(rankOf(i), v.res.picked.length) + 0.5));

    const front = (i: number, y: number, used: boolean, hot: boolean) => {
      const s = this.slot(i);
      poly([[s.x0, y, s.zb], [s.x1, y, s.zb], [s.x1, y, s.zt], [s.x0, y, s.zt]]);
      ctx.closePath();
      ctx.fillStyle = '#2a2a2a';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = hot ? 'rgba(239,239,239,0.95)' : used ? 'rgba(239,239,239,0.5)' : 'rgba(239,239,239,0.13)';
      ctx.stroke();
      if (!used) return;
      // the label card on the drawer: amber where the answer is filed
      const pal = this.tone(v, i);
      const mx = (s.x0 + s.x1) / 2;
      const mz = (s.zt + s.zb) / 2;
      poly([[mx - 0.13, y, mz - 0.02], [mx + 0.13, y, mz - 0.02], [mx + 0.13, y, mz + 0.1], [mx - 0.13, y, mz + 0.1]]);
      ctx.closePath();
      ctx.fillStyle = pal.top;
      ctx.fill();
      ctx.strokeStyle = LINE;
      ctx.beginPath();
      seg([mx - 0.08, y, mz - 0.1], [mx + 0.08, y, mz - 0.1]);
      ctx.stroke();
    };
    for (let i = 0; i < COLS * ROWS; i++) if (!(i < n && out(i) > 0.005)) front(i, D, i < n && filed(i), false);

    // drawers that are out, furthest from the eye first
    const open = [...Array(n).keys()].filter((i) => out(i) > 0.005);
    open.sort((a, b) => {
      const key = (i: number) => (i % COLS) * CW + out(i) + this.slot(i).zt;
      return key(a) - key(b);
    });
    for (const i of open) {
      const s = this.slot(i);
      const o = out(i);
      const hot = rankOf(i) >= 0;
      this.block(pen, s.x0, s.x1, D, D + o, s.zb, s.zt, TONES.system);
      front(i, D + o, true, hot);
      // the slip lying in the drawer, until it leaves for the stand
      if (flight(i) < 0.01 && o > 0.3) this.slip(pen, (s.x0 + s.x1) / 2, D + o * 0.5, s.zt + 0.01, this.tone(v, i), 0.46, Math.min(0.3, o * 0.6));
    }
    if (v.open > 0.9 && v.res.order.length) {
      const s = this.slot(v.res.order[0]);
      const o = out(v.res.order[0]);
      this.label('BEST MATCH', X(s.x0, D + o, s.zb) - 8, Y(s.x0, D + o, s.zb) + 14, 'right', 'rgba(239,239,239,0.75)');
    }

    // ---- the cutter: a board, what is left of the handbook, and the blade -----------------------------
    this.block(pen, BX0, BX1, BY0, BY1, 0, 0.14, TONES.system);
    const cutting = seg01(v.cut, 0, 0.7);
    const left = 1 - cutting;
    if (left > 0.01) this.block(pen, BX0 + 0.3, BX1 - 0.35, BY0 + 0.2, BY1 - 0.2, 0.14, 0.14 + 0.06 + 0.5 * left, TONES.user);
    const chop = cutting > 0 && cutting < 1 && !this.reduce ? Math.abs(Math.sin(cutting * n * Math.PI)) : 1;
    const hinge: P3 = [BX1 - 0.12, BY0, 0.14];
    const tip: P3 = [BX1 - 0.12, BY1 + 0.2, 0.2 + 1.15 * chop];
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    seg(hinge, tip);
    ctx.stroke();
    this.handle(X(...hinge), Y(...hinge));
    ctx.fillStyle = '#efefef';
    ctx.fillRect(Math.round(X(...tip)) - 4, Math.round(Y(...tip)) - 4, 8, 8);
    this.label('THE HANDBOOK', X(BX1, BY1), Y(BX1, BY1) + 22, 'center');

    // ---- slips on their way from the cutter to their drawers ------------------------------------------
    for (let i = 0; i < n; i++) {
      const f = seg01(v.cut, (i / n) * 0.7, (i / n) * 0.7 + 0.3);
      if (f <= 0 || f >= 1) continue;
      const s = this.slot(i);
      const e = ease(f);
      const x = lerp(BX1 - 0.6, (s.x0 + s.x1) / 2, e);
      const y = lerp((BY0 + BY1) / 2, D + 0.2, e);
      const z = lerp(0.7, (s.zt + s.zb) / 2, e) + Math.sin(f * Math.PI) * 1.3;
      this.slip(pen, x, y, z, this.tone(v, i));
    }

    // ---- on top: the owl, and the question beside it ---------------------------------------------------
    const stand: P3 = [(RX0 + RX1) / 2, (RY0 + RY1) / 2, RZ];
    const look = v.fetch > 0.02 ? [X(...stand), Y(...stand)] : v.open > 0.02 && v.res.order.length ? [X(this.slot(v.res.order[0]).x0, D + 1, this.slot(v.res.order[0]).zt), Y(this.slot(v.res.order[0]).x0, D + 1, this.slot(v.res.order[0]).zt)] : [X(BX1, BY1, 1), Y(BX1, BY1, 1)];
    if (v.ask > 0.001) {
      const e = ease(v.ask);
      const qx = lerp(WIDE + 3, WIDE - 1.5, e);
      const qz = Z1 + 0.02 + (1 - e) * 2.2 + Math.sin(v.ask * Math.PI) * 0.4;
      ctx.globalAlpha = clamp(v.ask * 3);
      this.slip(pen, qx, 0.65, qz, TONES.user, 0.9, 0.5);
      ctx.globalAlpha = 1;
      if (v.ask > 0.95) this.label('THE QUESTION', X(qx - 0.45, 0.4, Z1), Y(qx - 0.45, 0.4, Z1) - 12, 'right', 'rgba(239,239,239,0.75)');
    }
    this.owl(X(WIDE - 0.5, 0.65), Y(WIDE - 0.5, 0.65, Z1), Math.max(34, pen.u * 0.95), look[0], look[1]);

    // ---- the reading stand, and the slips that reach it ------------------------------------------------
    this.block(pen, RX0, RX1, RY0, RY1, 0, RZ, TONES.system);
    this.label('WHAT THE MODEL READS', X(RX1, RY1) + 4, Y(RX1, RY1) + 22, 'center');
    v.res.picked.forEach((i, j) => {
      const f = flight(i);
      if (f <= 0.01) return;
      const s = this.slot(i);
      const e = ease(f);
      const x = lerp((s.x0 + s.x1) / 2, stand[0], e);
      const y = lerp(D + out(i) * 0.5, stand[1], e);
      const z = lerp(s.zt + 0.05, RZ + 0.03 + j * 0.07, e) + Math.sin(f * Math.PI) * 1.1;
      this.slip(pen, x, y, z, this.tone(v, i), 0.7, 0.45);
    });

    ctx.setLineDash([]);
    this.onFrame?.();
  }
}
