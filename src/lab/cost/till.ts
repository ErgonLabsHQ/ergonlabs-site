// Drawing for "What one AI answer costs": a till that prints one request as a paper receipt, and a spike that
// holds a month of them. The paper stands on the till's slot and grows upwards as lines are printed, so the
// first line is at the top. Each line has a bar as long as its cost; the costliest one is amber.
//
// The picture is a pure function of a View: two receipts and how far between them we are (a saving being
// switched on), how many rows have been printed, how much of a second attempt has printed, and the pile.
// The page moves those with the scroll in the story and with the clock in the sandbox.

import { clamp, lerp, easeOut } from '../kit/clock';
import { Scene, TONES, LINE, LINE_DIM, C, S, iso, type Pen } from '../kit/scene';
import { cents, MODEL_LINE, type Line, type Receipt } from './bill';

export interface View {
  /** the receipt we are coming from and the one we are going to */
  a: Receipt;
  b: Receipt;
  mix: number;
  /** rows printed so far: 1 is the heading, then one per line, the last is the total */
  printed: number;
  /** 0..1, how much of the second attempt has printed under the total */
  retry: number;
  /** 0..1, how much of the month is on the spike */
  pile: number;
  /** height of the pile against the outline (the month with nothing switched on) */
  ratio: number;
  /** dollars that make a full-width bar */
  scale: number;
}

// The paper is laid out in px as seen at this zoom, then drawn on the plane it stands in.
const K = 80;
const TOP = 8;
const HEAD = 46;
const SUB = 16;
const ROW = 30;
const TOTAL = 40;
const AGAIN_HEAD = 22;
const AGAIN_ROW = 11;
const AGAIN_TOTAL = 30;

// the till, in world units
const TX = 3.3;
const TY = 1.8;
const TZ = 1.1;
const HX0 = 0.3;
const HX1 = 3;
const HY0 = 0.15;
const HY1 = 0.75;
const HZ = 1.45;
// the paper: a strip standing in the plane y = PY
const PX0 = 0.45;
const PW = 2.4;
const PY = 0.45;
// the spike
const SX0 = 4.6;
const SX1 = 5.8;
const SY0 = 0.3;
const SY1 = 1.5;
const BASE = 0.12;
const PILE = 3.2;
const SHEETS = 30;

const INK = '#232323';
const AMBER = '#f5a524';
const AMBER_DARK = '#a96c0e';
const FONT = 'Geist, ui-sans-serif, system-ui, sans-serif';
const MONO = '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

/** height of each printed row, in paper px */
function rows(r: Receipt) {
  const firstOut = r.lines.findIndex((l) => l.out);
  return [HEAD, ...r.lines.map((_, i) => ROW + (i === 0 || i === firstOut ? SUB : 0)), TOTAL];
}
/** how many rows a receipt has, the heading and the total included */
export const rowCount = (r: Receipt) => r.lines.length + 2;

export class Till extends Scene {
  view: View | null = null;
  /** leave room for the spike even before anything is on it */
  roomForPile = false;
  /** called once per clock step, for a page that moves the view over time */
  onStep: (() => void) | null = null;
  protected advance() {
    this.onStep?.();
  }
  protected reframe() {
    this.frame(true);
  }

  private again(r: Receipt) {
    return AGAIN_HEAD + r.lines.length * AGAIN_ROW + AGAIN_TOTAL;
  }
  /** paper length in px for this view (or for the whole receipt) */
  private length(v: View, whole = false) {
    const h = rows(v.b);
    const n = whole ? h.length : clamp(v.printed, 0, h.length);
    let len = TOP;
    for (let i = 0; i < h.length; i++) len += h[i] * clamp(n - i);
    return len + this.again(v.b) * (whole ? Math.ceil(v.retry) : v.retry);
  }

  /** Point the camera at the till, the whole receipt and, when it is in use, the spike. */
  frame(snap = false) {
    const v = this.view;
    if (!v) return;
    const top = HZ + this.length(v, true) / K + 0.15;
    const pts = [iso(0, 0, 0), iso(TX, 0, 0), iso(0, TY, 0), iso(TX, TY, 0), iso(PX0, PY, top), iso(PX0 + PW, PY, top), iso(TX, TY - 0.3, TZ + 1.1)];
    if (this.roomForPile || v.pile > 0) pts.push(iso(SX1, SY0, 0), iso(SX1, SY1, 0), iso(SX0, SY0, BASE + PILE * Math.max(1, v.ratio) + 0.35));
    this.fit(pts, snap);
  }

  /** css px box around the till and its paper, for the card image */
  bounds() {
    const v = this.view!;
    const top = HZ + this.length(v, true) / K;
    const pts = [this.project(0, TY, 0), this.project(TX, 0, 0), this.project(TX, TY, 0), this.project(PX0, PY, top), this.project(SX1, SY0, 0), this.project(SX1, SY1, 0)];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }

  draw() {
    const v = this.view;
    const pen = this.begin();
    if (!v) return;
    const { ctx } = this;
    this.grid(pen, -4, 10, -4, 7, 2.4, 1, 9);
    this.till(pen, v);
    const eye = this.paper(pen, v);
    // the owl sits on the till and reads the line being printed
    this.owl(pen.X(TX - 0.3, TY - 0.3), pen.Y(TX - 0.3, TY - 0.3, TZ), Math.max(34, pen.u * 0.95), eye[0], eye[1]);
    if (v.pile > 0.001) this.spike(pen, v);
    ctx.setLineDash([]);
    this.onFrame?.();
  }

  private till(pen: Pen, v: View) {
    const { ctx } = this;
    const { poly, seg, X, Y } = pen;
    this.block(pen, 0, TX, 0, TY, 0, TZ, TONES.system);
    // the cash drawer on the near side
    ctx.strokeStyle = LINE_DIM;
    ctx.lineWidth = 1;
    poly([[0.3, TY, 0.18], [TX - 0.3, TY, 0.18], [TX - 0.3, TY, 0.62], [0.3, TY, 0.62]]);
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = LINE;
    ctx.beginPath();
    seg([TX / 2 - 0.3, TY, 0.4], [TX / 2 + 0.3, TY, 0.4]);
    ctx.stroke();
    // the keys
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++) {
        const x = 0.4 + i * 0.5;
        const y = 0.95 + j * 0.26;
        poly([[x, y, TZ], [x + 0.32, y, TZ], [x + 0.32, y + 0.18, TZ], [x, y + 0.18, TZ]]);
        ctx.closePath();
        ctx.fillStyle = '#3a3a3a';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.stroke();
      }
    // the printer head, with the slot the paper comes out of
    this.block(pen, HX0, HX1, HY0, HY1, TZ, HZ, TONES.system);
    poly([[PX0 - 0.06, PY - 0.05, HZ], [PX0 + PW + 0.06, PY - 0.05, HZ], [PX0 + PW + 0.06, PY + 0.05, HZ], [PX0 - 0.06, PY + 0.05, HZ]]);
    ctx.closePath();
    ctx.fillStyle = '#0f0f0f';
    ctx.fill();
    // a light on the head while a row is coming out
    const printing = v.printed % 1 > 0.02 || (v.retry > 0.02 && v.retry < 0.98);
    ctx.fillStyle = printing ? AMBER : '#4c4c4c';
    const lx = X(HX1, HY1 - 0.12, TZ + 0.2);
    const ly = Y(HX1, HY1 - 0.12, TZ + 0.2);
    ctx.fillRect(Math.round(lx) - 2.5, Math.round(ly) - 2.5, 5, 5);
  }

  /** The receipt. Returns where the newest row is, in css px, for the owl to look at. */
  private paper(pen: Pen, v: View): [number, number] {
    const { ctx } = this;
    const len = this.length(v);
    const W = PW * K;
    const s = pen.u / K;
    const X0 = pen.X(PX0, PY);
    const Y0 = pen.Y(PX0, PY, HZ + len / K);
    const eye: [number, number] = [X0 + (W / 2) * C * s, Y0 + (W / 2) * S * s + Math.max(0, len - 12) * s];
    if (len < 0.5) return eye;
    const r = v.mix > 0.5 ? v.b : v.a;
    const cost = (i: number) => lerp(v.a.lines[i].cost, v.b.lines[i].cost, v.mix);
    const total = lerp(v.a.total, v.b.total, v.mix);

    ctx.save();
    // from here on we draw on the paper: x along its width, y down from its top edge
    ctx.transform(C * s, S * s, 0, s, X0, Y0);
    ctx.beginPath();
    // a torn top edge
    ctx.moveTo(0, len);
    ctx.lineTo(0, 4);
    for (let x = 0; x < W; x += 8) {
      ctx.lineTo(x + 4, 0);
      ctx.lineTo(Math.min(W, x + 8), 4);
    }
    ctx.lineTo(W, len);
    ctx.closePath();
    ctx.fillStyle = '#ececec';
    ctx.fill();
    ctx.clip();
    const shade = ctx.createLinearGradient(0, len - 26, 0, len);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.2)');

    const text = (t: string, x: number, y: number, font: string, color = INK, align: CanvasTextAlign = 'left') => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(t, x, y);
    };
    const rule = (y: number) => {
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(10, y);
      ctx.lineTo(W - 10, y);
      ctx.stroke();
      ctx.setLineDash([]);
    };

    let y = TOP;
    text('ONE REQUEST', 10, y + 19, `700 13px ${FONT}`);
    text(`${MODEL_LINE[r.model]} · EXAMPLE RATES`, 10, y + 33, `700 7px ${FONT}`, '#707070');
    rule(y + HEAD - 5);
    y += HEAD;
    const firstOut = r.lines.findIndex((l) => l.out);
    r.lines.forEach((l: Line, i) => {
      if (i === 0 || i === firstOut) {
        text(l.out ? 'WRITTEN BY THE MODEL' : 'READ BY THE MODEL', 10, y + 11, `700 7px ${FONT}`, '#8a8a8a');
        y += SUB;
      }
      const c = cost(i);
      text(l.short, 10, y + 11, `700 9.5px ${FONT}`);
      // a stamp where a saving applies
      const ta = v.a.lines[i].tag;
      const tb = v.b.lines[i].tag;
      const tag = tb || ta;
      const alpha = ta === tb ? (tb ? 1 : 0) : tb ? v.mix : 1 - v.mix;
      if (tag && alpha > 0.01) {
        ctx.font = `700 9.5px ${FONT}`;
        const tx = 10 + ctx.measureText(l.short).width + 7;
        ctx.globalAlpha = alpha;
        ctx.font = `700 6.5px ${FONT}`;
        const tw = ctx.measureText(tag).width + 8;
        ctx.strokeStyle = AMBER_DARK;
        ctx.lineWidth = 1;
        ctx.strokeRect(tx + 0.5, y + 2.5, tw, 10);
        text(tag, tx + 4.5, y + 10, `700 6.5px ${FONT}`, AMBER_DARK);
        ctx.globalAlpha = 1;
      }
      text(`${cents(c)}¢`, W - 10, y + 11, `600 9.5px ${MONO}`, INK, 'right');
      ctx.fillStyle = 'rgba(0,0,0,0.09)';
      ctx.fillRect(10, y + 17, W - 20, 5);
      ctx.fillStyle = l.key === r.top ? AMBER : '#4a4a4a';
      ctx.fillRect(10, y + 17, (W - 20) * clamp(c / v.scale), 5);
      y += ROW;
    });
    rule(y + 6);
    text('TOTAL', 10, y + 28, `700 12px ${FONT}`);
    text(`${cents(total)}¢`, W - 10, y + 28, `700 14px ${MONO}`, INK, 'right');
    y += TOTAL;

    // the second attempt: the same lines again, smaller
    if (v.retry > 0.001) {
      ctx.fillStyle = 'rgba(245,165,36,0.2)';
      ctx.fillRect(0, y, W, this.again(r));
      text('FAILED · SENT AGAIN', 10, y + 15, `700 8.5px ${FONT}`, AMBER_DARK);
      y += AGAIN_HEAD;
      r.lines.forEach((_, i) => {
        ctx.fillStyle = '#4a4a4a';
        ctx.fillRect(10, y + 2, (W - 20) * clamp(cost(i) / v.scale), 5);
        y += AGAIN_ROW;
      });
      rule(y + 4);
      text('PAID TWICE', 10, y + 22, `700 10px ${FONT}`);
      text(`${cents(total * 2)}¢`, W - 10, y + 22, `700 12px ${MONO}`, INK, 'right');
    }
    // darker where the paper leaves the slot
    ctx.fillStyle = shade;
    ctx.fillRect(0, len - 26, W, 26);
    ctx.restore();
    return eye;
  }

  /** A month of receipts on a spike, one sheet a day, inside an outline of the month with no savings. */
  private spike(pen: Pen, v: View) {
    const { ctx } = this;
    const { X, Y, seg } = pen;
    const mx = (SX0 + SX1) / 2;
    const my = (SY0 + SY1) / 2;
    ctx.globalAlpha = clamp(v.pile * 6);
    this.block(pen, SX0, SX1, SY0, SY1, 0, BASE, TONES.system);
    const pinTop = BASE + PILE * Math.max(1, v.ratio) + 0.3;
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    seg([mx, my, BASE], [mx, my, pinTop]);
    ctx.stroke();
    // the outline: how high the month stands with nothing switched on
    const [ox0, ox1, oy0, oy1, oz] = [SX0 + 0.1, SX1 - 0.1, SY0 + 0.1, SY1 - 0.1, BASE + PILE];
    ctx.lineWidth = 1;
    ctx.strokeStyle = LINE_DIM;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    seg([ox1, oy0, BASE], [ox1, oy0, oz]);
    seg([ox1, oy1, BASE], [ox1, oy1, oz]);
    seg([ox0, oy1, BASE], [ox0, oy1, oz]);
    seg([ox0, oy0, oz], [ox1, oy0, oz]);
    seg([ox1, oy0, oz], [ox1, oy1, oz]);
    seg([ox1, oy1, oz], [ox0, oy1, oz]);
    seg([ox0, oy1, oz], [ox0, oy0, oz]);
    ctx.stroke();
    ctx.setLineDash([]);
    // the sheets, one a day, each dropping onto the pile
    const h = (PILE * v.ratio) / SHEETS;
    const shown = v.pile * SHEETS;
    for (let i = 0; i < Math.ceil(shown - 1e-6); i++) {
      const f = clamp(shown - i);
      const drop = this.reduce ? 0 : (1 - easeOut(f)) * 1.1;
      const z = BASE + i * h + drop;
      ctx.globalAlpha = Math.min(1, f * 1.6);
      // anything standing above the outline is extra money
      this.block(pen, ox0 + 0.04, ox1 - 0.04, oy0 + 0.04, oy1 - 0.04, z, z + h * 0.84, z + h * 0.5 > oz + 0.01 ? TONES.fact : TONES.user);
    }
    ctx.globalAlpha = clamp(v.pile * 6);
    const top = BASE + h * Math.ceil(shown);
    if (top < pinTop) {
      ctx.strokeStyle = LINE;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      seg([mx, my, Math.max(BASE, top)], [mx, my, pinTop]);
      ctx.stroke();
    }
    this.label('ONE SHEET A DAY', X(SX1, SY1) + 4, Y(SX1, SY1) + 22, 'center');
    this.label('NO SAVINGS', X(ox1, oy0, oz) + 10, Y(ox1, oy0, oz) + 3, 'left', 'rgba(239,239,239,0.4)');
    ctx.globalAlpha = 1;
  }
}
