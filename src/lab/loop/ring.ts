// Drawing for "An AI agent is a loop": the run as a flat spiral. One turn of the spiral is one lap of the
// loop, with four stations on it: the model reads and writes (top), the tool call leaves (right), the app runs
// the tool (bottom), the result goes back in (left). The distance from the centre is the size of the
// conversation, so every lap sits further out than the one before: there is more to read each time.
//
// The picture is a pure function of a View (a Run, a position u in laps, and how much of the newest entry has
// arrived). The page moves u with the scroll in the story and with the clock in the sandbox.

import { clamp, lerp } from '../kit/clock';
import { Scene } from '../kit/scene';
import { TOOLS, type Entry, type Run, type ToolName } from './agent';

export interface View {
  run: Run;
  /** where the comet is, in laps: 2.25 is a quarter of the way round the third lap */
  u: number;
  /** 0..1, how far the newest entry has arrived */
  live: number;
}

const TAU = Math.PI * 2;
const SIZE_MAX = 250;
const NAME: Record<ToolName, string> = { find_booking: 'BOOKINGS', refund_policy: 'POLICY', issue_refund: 'REFUNDS' };
const INK = 'rgba(239,239,239,';
const AMBER = '#f5a524';

/** Where the comet rests for a run that is standing still. */
export function pose(run: Run): number {
  const L = Math.max(0, run.laps - 1);
  switch (run.state) {
    case 'empty':
      return 0;
    case 'idle':
      return run.laps;
    case 'called':
      return L + 0.25;
    case 'gate':
      return L + 0.4;
    case 'ran':
      return L + 0.5;
    default:
      return run.end === 'cap' ? run.laps : L + 0.25;
  }
}

/** Where on the spiral each entry joins the conversation. */
function joins(e: Entry): number {
  if (e.lap === 0) return 0;
  return e.lap - 1 + (e.kind === 'call' || e.kind === 'answer' ? 0.25 : 0.75);
}

const smooth = (t: number) => {
  const k = clamp(t);
  return k * k * (3 - 2 * k);
};

export class Ring extends Scene {
  view: View | null = null;
  /** the middle of the spiral and its largest radius, in css px */
  cx = 0;
  cy = 0;
  R = 100;

  constructor(canvas: HTMLCanvasElement) {
    super(canvas);
    this.layout();
  }
  protected reframe() {
    this.layout();
  }
  /** called once per clock step, for a page that moves the view over time */
  onStep: (() => void) | null = null;
  protected advance() {
    this.onStep?.();
  }
  layout() {
    const w = this.W - this.inset.l - this.inset.r;
    const h = this.H - this.inset.t - this.inset.b;
    // above the spiral: the owl. Below it: the three tool sockets. At the sides: the short station labels.
    const side = this.W < 620 ? 14 : 62;
    this.R = Math.max(70, Math.min(w / 2 - side, (h - 26 - 100) / 2.3));
    const used = this.R * 2.3 + 26 + 100;
    this.cx = this.inset.l + w / 2;
    this.cy = this.inset.t + (h - used) / 2 + this.R * 0.3 + 26 + this.R;
  }

  /** conversation size, in tokens, at position u */
  private size(u: number) {
    let n = 0;
    for (const e of this.view!.run.entries) {
      if (e.kind === 'note') continue;
      n += e.toks.length * smooth((u - joins(e) + 0.1) / 0.2);
    }
    return n;
  }
  private radius(u: number) {
    return this.R * lerp(0.3, 1, clamp(this.size(u) / SIZE_MAX));
  }
  /** css px of position u on the spiral */
  at(u: number): [number, number] {
    const a = u * TAU - Math.PI / 2;
    const r = this.radius(u);
    return [this.cx + Math.cos(a) * r, this.cy + Math.sin(a) * r];
  }
  /** where the answer leaves the loop, for the page's bubble */
  exit(): [number, number] | null {
    const v = this.view;
    if (!v || v.run.end !== 'answer') return null;
    const [x, y] = this.at(pose(v.run));
    return [x + (this.W < 620 ? 26 : 52) * v.live, y];
  }

  draw() {
    const { ctx, W, H, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const v = this.view;
    if (!v) return;
    const { cx, cy, R } = this;
    const run = v.run;
    const u = v.u;
    const narrow = W < 620;
    const frac = u - Math.floor(u);
    const lap = Math.floor(u + 1e-6);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';

    // faint guide circles and the four spokes
    ctx.lineWidth = 1;
    for (const k of [0.3, 0.65, 1]) {
      ctx.strokeStyle = INK + (k === 1 ? '0.10)' : '0.05)');
      ctx.beginPath();
      ctx.arc(cx, cy, R * k, 0, TAU);
      ctx.stroke();
    }
    const near = (q: number) => Math.exp(-Math.pow((((frac - q + 0.5) % 1) + 1) % 1 - 0.5, 2) / 0.006);
    const spokes: [number, string, CanvasTextAlign, number, number][] = [
      [0, '', 'center', 0, -1],
      [0.25, narrow ? '' : 'CALL OUT', 'left', 1, 0],
      [0.5, '', 'center', 0, 1],
      [0.75, narrow ? '' : 'RESULT IN', 'right', -1, 0],
    ];
    ctx.setLineDash([3, 4]);
    for (const [q, text, align, dx, dy] of spokes) {
      const hot = u > 0 ? near(q) : 0;
      ctx.strokeStyle = INK + (0.16 + hot * 0.4) + ')';
      ctx.beginPath();
      ctx.moveTo(cx + dx * R * 0.22, cy + dy * R * 0.22);
      ctx.lineTo(cx + dx * (R + (dy ? 10 : 58)), cy + dy * (R + 10));
      ctx.stroke();
      if (text) this.label(text, cx + dx * (R + 8), cy - 9, align === 'left' ? 'right' : 'left', INK + (0.5 + hot * 0.45) + ')', true);
    }
    ctx.setLineDash([]);

    // the spiral so far: one stretch per quarter lap, so each can carry its own meaning
    const laps = new Map<number, { call?: Entry; back?: Entry; answer?: Entry }>();
    for (const e of run.entries) {
      if (!e.lap) continue;
      const l = laps.get(e.lap - 1) ?? {};
      if (e.kind === 'call') l.call = e;
      else if (e.kind === 'answer') l.answer = e;
      else if (e.kind === 'result' || e.kind === 'error') l.back = e;
      laps.set(e.lap - 1, l);
    }
    const stroke = (a: number, b: number, style: string, width: number, dash?: number[]) => {
      if (b <= a) return;
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.setLineDash(dash ?? []);
      ctx.beginPath();
      const n = Math.max(2, Math.ceil((b - a) * 90));
      for (let i = 0; i <= n; i++) {
        const [x, y] = this.at(lerp(a, b, i / n));
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    };
    for (let l = 0; l <= lap; l++) {
      const info = laps.get(l);
      const cur = l === lap;
      const base = cur ? 0.9 : 0.42;
      // reading and writing
      stroke(l, Math.min(u, l + 0.25), INK + base * 0.75 + ')', cur ? 2 : 1.5);
      // the call on its way to the tool
      stroke(l + 0.25, Math.min(u, l + 0.5), cur ? AMBER : INK + base + ')', cur ? 2.5 : 1.5);
      // what comes back: a result is solid, an error is a broken amber line
      const bad = info?.back?.kind === 'error';
      stroke(l + 0.5, Math.min(u, l + 1), bad ? AMBER : INK + (cur ? 1 : 0.6) + ')', cur ? 2.5 : 1.5, bad ? [5, 4] : undefined);
    }
    // small square where each entry joined
    for (const e of run.entries) {
      const j = joins(e);
      if (!e.lap || j > u + 0.001 || e.kind === 'note') continue;
      const [x, y] = this.at(j);
      ctx.fillStyle = '#232323';
      ctx.strokeStyle = e.kind === 'error' ? AMBER : INK + '0.85)';
      ctx.lineWidth = 1;
      ctx.fillRect(Math.round(x) - 3, Math.round(y) - 3, 6, 6);
      ctx.strokeRect(Math.round(x) - 3, Math.round(y) - 3, 6, 6);
    }

    // the answer leaves the loop
    const out = this.exit();
    if (out && v.live > 0.02) {
      const [x0, y0] = this.at(pose(run));
      ctx.strokeStyle = INK + '0.95)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(out[0], out[1]);
      ctx.stroke();
      ctx.fillStyle = INK + '0.95)';
      ctx.beginPath();
      ctx.moveTo(out[0] + 9, out[1]);
      ctx.lineTo(out[0] - 1, out[1] - 5);
      ctx.lineTo(out[0] - 1, out[1] + 5);
      ctx.fill();
    }

    // the approval gate: a bar across the path just before the tools
    if (run.set.approve) {
      const g = lap + 0.4;
      const refund = laps.get(lap)?.call?.tool === 'issue_refund';
      const a = 0.4 * TAU - Math.PI / 2;
      const r = refund ? this.radius(g) : R * 0.92;
      const open = refund && (run.state === 'ran' || !!laps.get(lap)?.back) && laps.get(lap)?.back?.kind !== 'error' ? 1 : 0;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      ctx.strokeStyle = open ? INK + '0.45)' : AMBER;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - Math.cos(a) * 15, y - Math.sin(a) * 15);
      ctx.lineTo(x + Math.cos(a) * 15, y + Math.sin(a) * 15);
      ctx.stroke();
      const text = open ? 'APPROVED' : run.state === 'gate' ? 'WAITING FOR A PERSON' : 'NEEDS A PERSON';
      if (!narrow || run.state === 'gate') this.label(text, x + 24, y + 22, 'left', open ? INK + '0.5)' : AMBER, true);
    }

    // the three tools under the bottom station
    const gap = narrow ? 84 : 104;
    const sy = cy + R + 46;
    const active = frac > 0.3 && frac < 0.8 ? (laps.get(lap)?.call?.tool ?? null) : null;
    ctx.lineWidth = 1;
    ctx.strokeStyle = INK + '0.2)';
    ctx.beginPath();
    ctx.moveTo(cx, cy + R + 10);
    ctx.lineTo(cx, sy - 26);
    ctx.moveTo(cx - gap, sy - 26);
    ctx.lineTo(cx + gap, sy - 26);
    for (const i of [-1, 0, 1]) {
      ctx.moveTo(cx + i * gap, sy - 26);
      ctx.lineTo(cx + i * gap, sy - 12);
    }
    ctx.stroke();
    TOOLS.forEach((t, i) => {
      const x = cx + (i - 1) * gap;
      const on = active === t;
      const failed = on ? frac > 0.5 && laps.get(lap)?.back?.kind === 'error' && run.set.broken === t : run.set.broken === t && !run.set.once && run.entries.some((e) => e.kind === 'error' && e.tool === t);
      const busy = on && frac >= 0.45 && frac < 0.56 && !this.reduce ? Math.sin(this.time * 22) * 2 : 0;
      const s = 11 + (on ? 2 : 0);
      ctx.fillStyle = on && !failed ? (frac < 0.5 ? AMBER : '#dcdcdc') : '#232323';
      ctx.strokeStyle = failed ? AMBER : INK + (on ? '1)' : '0.6)');
      ctx.fillRect(x - s, sy - s + busy, s * 2, s * 2);
      ctx.strokeRect(Math.round(x - s) + 0.5, Math.round(sy - s + busy) + 0.5, s * 2, s * 2);
      if (failed) {
        ctx.beginPath();
        ctx.moveTo(x - s, sy - s);
        ctx.lineTo(x + s, sy + s);
        ctx.moveTo(x + s, sy - s);
        ctx.lineTo(x - s, sy + s);
        ctx.stroke();
      }
      this.label(NAME[t], x, sy + 32, 'center', failed ? AMBER : INK + (on ? '0.95)' : '0.5)'), true);
      if (failed) this.label('TIMED OUT', x, sy + 46, 'center', AMBER, true);
    });

    // the comet and its tail
    if (u > 0.001 || run.state !== 'empty') {
      const tail = 0.16;
      for (let i = 0; i < 14; i++) {
        const a = Math.max(0, u - tail * (1 - i / 14));
        const b = Math.max(0, u - tail * (1 - (i + 1) / 14));
        stroke(a, b, `rgba(245,165,36,${(0.05 + (i / 14) * 0.5).toFixed(3)})`, 2 + (i / 14) * 3);
      }
      const [x, y] = this.at(u);
      const pulse = this.reduce ? 0 : Math.sin(this.time * 5) * 1.2;
      ctx.fillStyle = 'rgba(245,165,36,0.16)';
      ctx.beginPath();
      ctx.arc(x, y, 15 + pulse, 0, TAU);
      ctx.fill();
      ctx.fillStyle = AMBER;
      ctx.fillRect(Math.round(x) - 5, Math.round(y) - 5, 10, 10);
      ctx.strokeStyle = '#232323';
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(x) - 4.5, Math.round(y) - 4.5, 9, 9);

      // the owl sits at the top station and watches the comet go round
      const size = Math.max(40, R * 0.3);
      const oy = narrow ? cy - R - 12 : cy - R - 16;
      this.owl(cx, oy, narrow ? 38 : size, x, y);
      if (!narrow) this.label('MODEL READS, THEN WRITES', cx + size * 0.5 + 6, oy - size * 0.45, 'left', INK + (0.5 + near(0) * 0.45) + ')', true);
    }

    this.onFrame?.();
  }
}
