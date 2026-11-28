// The clock every lab scene runs on. Time moves in fixed steps of one sixtieth of a second, so a scene plays
// the same on every screen and a film can be captured one frame at a time (kit/film.ts). Canvas scenes extend
// Scene (kit/scene.ts); scenes built from page elements extend Clock directly and set styles in draw().

export const DT = 1 / 60;

export class Clock {
  time = 0;
  running = false;
  /** true when the visitor asked for reduced motion: delays collapse and springs snap */
  reduce = false;
  private queue: { at: number; fn: () => void }[] = [];
  private acc = 0;
  private last = 0;
  private raf = 0;

  constructor() {
    this.reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /** Run something later on the scene clock. */
  after(delay: number, fn: () => void) {
    this.queue.push({ at: this.time + (this.reduce ? 0 : delay), fn });
  }
  /** Forget everything queued with after(). */
  cancel() {
    this.queue = [];
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      this.acc += Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      while (this.acc >= DT) {
        this.step();
        this.acc -= DT;
      }
      this.draw();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /** Advance the scene by one sixtieth of a second. */
  step() {
    this.time += DT;
    if (this.queue.length) {
      const due = this.queue.filter((q) => q.at <= this.time);
      if (due.length) {
        this.queue = this.queue.filter((q) => q.at > this.time);
        for (const q of due) q.fn();
      }
    }
    this.update();
  }

  /** One step of the scene's own motion. */
  protected update() {}
  /** Show the current state. */
  draw() {}
}

/** A value that springs towards a target. k = stiffness, c = damping. */
export class Spring {
  v = 0;
  constructor(
    public x = 0,
    public to = x,
    public k = 150,
    public c = 19,
  ) {}
  step() {
    this.v += ((this.to - this.x) * this.k - this.v * this.c) * DT;
    this.x += this.v * DT;
    return this.x;
  }
  snap(to = this.to) {
    this.to = to;
    this.x = to;
    this.v = 0;
  }
}

export function ease(t: number) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}
export function easeOut(t: number) {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
}
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
