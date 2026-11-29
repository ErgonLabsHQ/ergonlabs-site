import { clamp, easeOut, lerp } from '../kit/clock';
import { iso, Scene, TONES, type P3, type Pal, type Pen } from '../kit/scene';
import { amount, cases, facts, type Beat, type Fact, type InvoiceCase, type Mode } from './invoice';

const AMBER = '#f5a524';
const BASE: Pal = { top: '#292929', left: '#202020', right: '#242424', line: '#4b4b4b' };
const LAYER: Pal = { top: '#3b3b3b', left: '#282828', right: '#303030', line: '#696969' };
const DARK: Pal = { top: '#333333', left: '#252525', right: '#292929', line: '#505050' };
const LIVE: Pal = { top: '#57411d', left: '#3c301c', right: '#49371e', line: '#b78b48' };
const INPUTS: Record<Fact, P3> = {
  billed: [1.35, 1.1, 0.43],
  ordered: [1.35, 3.18, 0.43],
  received: [1.35, 5.26, 0.43],
};
const MODEL: P3 = [4.45, 3.28, 0.83];
const RULE: P3 = [5.22, 1.1, 0.49];
const OUTPUT: P3 = [6.76, 3.68, 0.41];

export class ReasoningScene extends Scene {
  private invoice: InvoiceCase = cases[0];
  private mode: Mode = 'quick';
  private seen = new Set<Fact>();
  private beat: Beat | null = null;
  private at = -10;

  start() {
    if (this.reduce) this.draw();
    else super.start();
  }

  protected reframe() {
    this.maxZoom = 68;
    this.inset = { l: 7, r: 7, t: 10, b: 14 };
    this.fit([
      iso(0, 6.45), iso(7.85, 0), iso(7.85, 6.45), iso(0, 0, 0.2), iso(...MODEL),
    ], true);
  }

  load(invoice: InvoiceCase, mode: Mode) {
    this.invoice = invoice;
    this.mode = mode;
    this.seen.clear();
    this.beat = null;
  }

  show(beat: Beat, instant: boolean) {
    this.beat = beat;
    if (beat.fact) this.seen.add(beat.fact);
    this.at = this.time - (instant ? 1 : 0);
  }

  private line(pen: Pen, path: P3[], color: string, dashed = false) {
    const { ctx } = this;
    ctx.beginPath();
    path.forEach(([x, y, z], i) => {
      if (i === 0) ctx.moveTo(pen.X(x, y, z), pen.Y(x, y, z));
      else ctx.lineTo(pen.X(x, y, z), pen.Y(x, y, z));
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    if (dashed) ctx.setLineDash([4, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private path(a: P3, b: P3): P3[] {
    return [a, [3.15, a[1], 0.37], [3.15, b[1], 0.37], b];
  }

  private signal(pen: Pen, points: P3[], progress: number) {
    const n = (points.length - 1) * Math.min(progress, 0.9999);
    const a = points[Math.floor(n)];
    const b = points[Math.floor(n) + 1];
    const k = n % 1;
    const x = pen.X(lerp(a[0], b[0], k), lerp(a[1], b[1], k));
    const y = pen.Y(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k));
    const { ctx } = this;
    const glow = ctx.createRadialGradient(x, y, 1, x, y, 17);
    glow.addColorStop(0, '#f5a524aa');
    glow.addColorStop(1, '#f5a52400');
    ctx.fillStyle = glow;
    ctx.fillRect(x - 17, y - 17, 34, 34);
    ctx.fillStyle = AMBER;
    ctx.fillRect(x - 2.5, y - 2.5, 5, 5);
  }

  private tile(pen: Pen, center: P3, size: number, z: number, height: number, palette: Pal) {
    const [x, y] = center;
    this.block(pen, x - size, x + size, y - size, y + size, z, z + height, palette);
  }

  draw() {
    const pen = this.begin();
    const { ctx } = this;
    const age = this.time - this.at;
    const actor = this.mode === 'rule' ? RULE : MODEL;
    const focused = this.beat?.fact;
    const answer = this.beat?.answer;
    const visiblyActive = this.beat !== null;

    this.grid(pen, -5, 13, -5, 11, 3.5, 2.6, 10);
    this.block(pen, 0, 7.85, 0, 6.45, -0.18, 0.12, BASE);
    for (const { id } of facts) {
      const origin = INPUTS[id];
      const exists = amount(id, this.invoice) !== null;
      this.line(pen, this.path(origin, actor), this.seen.has(id) && exists ? '#b78845' : '#535353', !exists);
    }
    this.line(pen, [actor, [actor[0] + 1.04, actor[1], 0.22], OUTPUT], answer ? '#e1a347' : '#535353');

    for (const { id } of facts) {
      const origin = INPUTS[id];
      const hasRecord = amount(id, this.invoice) !== null;
      const isRead = this.seen.has(id);
      const raised = isRead ? 0.16 * (focused === id && !this.reduce ? easeOut(age * 3) : 1) : 0;
      const top = 0.39 + raised;
      this.tile(pen, origin, 0.76, 0.12, 0.13, DARK);
      if (hasRecord) {
        this.tile(pen, origin, 0.63, top - 0.12, 0.12, isRead ? LIVE : LAYER);
        for (let i = 0; i < 3; i++) {
          const y = origin[1] - 0.28 + i * 0.24;
          this.line(pen, [[origin[0] - 0.38, y, top], [origin[0] + 0.32 - i * 0.09, y, top]], isRead ? '#e7b66f' : '#b4b4b4');
        }
      } else {
        const [x, y] = origin;
        const z = 0.26;
        this.line(pen, [[x - 0.43, y - 0.43, z], [x + 0.43, y + 0.43, z]], '#b78845', true);
        this.line(pen, [[x + 0.43, y - 0.43, z], [x - 0.43, y + 0.43, z]], '#b78845', true);
      }
    }

    this.tile(pen, RULE, 0.65, 0.12, 0.21, DARK);
    this.tile(pen, RULE, 0.48, 0.33, 0.15, actor === RULE ? LIVE : LAYER);
    const [gx, gy, gz] = RULE;
    this.line(pen, [[gx - 0.22, gy + 0.06, gz], [gx - 0.05, gy + 0.23, gz], [gx + 0.25, gy - 0.21, gz]], actor === RULE ? AMBER : '#929292');

    this.tile(pen, MODEL, 1.08, 0.12, 0.21, DARK);
    this.tile(pen, MODEL, 0.92, 0.33, 0.26, actor === MODEL ? LIVE : DARK);
    this.tile(pen, MODEL, 0.74, 0.59, 0.24, LAYER);
    const [mx, my, mz] = MODEL;
    const [owlX, owlY] = this.project(mx, my, mz);
    const gaze = focused ? this.project(...INPUTS[focused]) : this.project(...OUTPUT);
    this.owl(owlX, owlY, clamp(pen.u * 1.65, 42, 92), ...gaze);

    this.tile(pen, OUTPUT, 0.76, 0.12, 0.16, DARK);
    const [ox, oy] = this.project(...OUTPUT);
    const lift = answer && !this.reduce ? easeOut(age * 2.8) * 0.4 : 0;
    this.tile(pen, OUTPUT, 0.57, 0.28 + lift, 0.12, answer ? TONES.fact : LAYER);
    if (answer) {
      const mark = this.beat?.tone === 'miss' ? '!' : this.beat?.tone === 'review' ? '?' : '✓';
      this.label(mark, ox, oy - lift * pen.u + 4, 'center', '#1a1a1a', true);
    }

    if (!this.reduce && focused && amount(focused, this.invoice) !== null && age < 0.82) {
      this.signal(pen, this.path(INPUTS[focused], actor), age / 0.82);
    }
    if (!this.reduce && answer && age < 0.72) {
      this.signal(pen, [actor, [actor[0] + 1.04, actor[1], 0.22], OUTPUT], age / 0.72);
    }
    if (!this.reduce && !visiblyActive) {
      const phase = (this.time / 2.8) % 1;
      ctx.save();
      ctx.globalAlpha = 0.4 * Math.sin(phase * Math.PI);
      this.signal(pen, this.path(INPUTS.billed, MODEL), phase);
      ctx.restore();
    }

    const [ruleX, ruleY] = this.project(gx, gy, gz);
    this.label('APP RULE', ruleX, ruleY + 30, 'center', actor === RULE ? AMBER : '#a1a1a1', true);
    this.label('MODEL', owlX - 1, owlY + 43, 'center', actor === MODEL ? '#efefef' : '#a1a1a1', true);
    this.label('ANSWER', ox, oy + 27, 'center', answer ? AMBER : '#a1a1a1', true);
  }
}
