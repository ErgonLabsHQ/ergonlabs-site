// Page behaviour for /lab/ugly-to-polished. One booking screen (components/lab/TripScreen.astro) gets eight
// fixes. Each fix is a number from 0 to 1 set on the screen as --f1 .. --f8; its CSS blends every measurement
// and colour with it. The visitor does each fix (a slider, a question, a click on the screen itself) and the
// page checks the answer; scrolling past a fix does it for them. A canvas over the stage draws the critique
// marks, and every number on them is measured from the live screen.
// After the story: a timed test, switches with a before/after wipe, and a checklist to copy.
import { Clock, clamp, lerp } from '../kit/clock';
import { $, $$, FILM, mobile, runWhileVisible } from '../kit/story';
import { filmRig } from '../kit/film';

const N = 8;
const PINK = '#ff2d75';
const GREEN = '#127a45';
type F = number[];

function setF(el: HTMLElement, f: F) {
  f.forEach((v, i) => el.style.setProperty(`--f${i + 1}`, v.toFixed(4)));
}

// ---- colour, for the contrast marks ----------------------------------------------------------------------

/** Read any computed colour ("rgb(…)", "rgba(…)", "color(srgb …)") as [r, g, b, a] with r, g, b in 0..1. */
function rgba(css: string): [number, number, number, number] {
  const n = (css.match(/-?[\d.]+(?:e-?\d+)?%?/g) ?? []).map((s) => (s.endsWith('%') ? parseFloat(s) / 100 : parseFloat(s)));
  if (css.startsWith('color(')) return [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0, n[3] ?? 1];
  return [(n[0] ?? 0) / 255, (n[1] ?? 0) / 255, (n[2] ?? 0) / 255, n[3] ?? 1];
}
function over(top: [number, number, number, number], under: [number, number, number, number]): [number, number, number, number] {
  const a = top[3];
  return [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a), 1];
}
/** Relative luminance and contrast ratio, as WCAG 2 defines them. */
function lum([r, g, b]: number[]) {
  const c = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}
function contrast(a: number[], b: number[]) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const hex = (c: number[]) => '#' + c.slice(0, 3).map((v) => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('');
const cs = (el: Element) => getComputedStyle(el);
/** Contrast of an element's text against the surface it sits on. */
function textContrast(el: Element, surface: Element) {
  const bg = rgba(cs(surface).backgroundColor);
  return contrast(over(rgba(cs(el).color), bg), bg);
}

// ---- the stage: the screen, its fixes and the critique marks ---------------------------------------------

class Stage extends Clock {
  ctx: CanvasRenderingContext2D;
  W = 1;
  H = 1;
  f: F = Array(N).fill(0);
  to: F = Array(N).fill(0);
  /** which fix is being marked up (1..8), 0 for none, and how strongly */
  fix = 0;
  alpha = 0;
  /** fix 8: the visitor has made the button answer */
  alive = false;
  q: Record<string, HTMLElement | null>;
  cards: HTMLElement[];

  constructor(
    public stage: HTMLElement,
    public canvas: HTMLCanvasElement,
    public screen: HTMLElement,
  ) {
    super();
    this.ctx = canvas.getContext('2d')!;
    this.cards = $$('[data-pc]', screen);
    const c = this.cards[0];
    const g = (k: string, root: ParentNode = c) => $(`[data-role="${k}"]`, root);
    this.q = {
      bar: $('.ps-bar', screen),
      count: g('count', screen),
      filter: $('.ps-filters li', screen),
      img: g('img'),
      badge: g('badge'),
      title: g('title'),
      meta: g('meta'),
      list: g('list'),
      price: g('price'),
      b1: g('b1'),
      b2: g('b2'),
      b3: g('b3'),
    };
    this.size();
  }
  size() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.W = Math.max(1, r.width);
    this.H = Math.max(1, r.height);
    this.canvas.width = Math.round(this.W * dpr);
    this.canvas.height = Math.round(this.H * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  protected update() {
    this.f = this.f.map((v, i) => (this.reduce || Math.abs(this.to[i] - v) < 0.002 ? this.to[i] : v + (this.to[i] - v) * 0.16));
  }
  /** an element's box in the stage's own coordinates */
  private box(el: Element | null) {
    const s = this.stage.getBoundingClientRect();
    const r = el?.getBoundingClientRect() ?? s;
    return { l: r.left - s.left, t: r.top - s.top, r: r.right - s.left, b: r.bottom - s.top, w: r.width, h: r.height };
  }
  /** A small filled label, like the measurement badges in a design tool. */
  private tag(t: string, x: number, y: number, align: CanvasTextAlign = 'left', color = PINK) {
    const { ctx } = this;
    // on a phone the screen is drawn at about half size, so the labels shrink with it
    const small = this.W < 600;
    ctx.font = `700 ${small ? 8 : 10.5}px "Geist Mono", ui-monospace, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const pad = small ? 3 : 5;
    const half = small ? 6 : 8;
    const w = ctx.measureText(t).width + pad * 2;
    const x0 = clamp(align === 'left' ? x : align === 'right' ? x - w : x - w / 2, 2, this.W - w - 2);
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x0), Math.round(y - half), Math.round(w), half * 2);
    ctx.fillStyle = '#fff';
    ctx.fillText(t, Math.round(x0) + pad, Math.round(y) + 0.5);
    ctx.fillStyle = PINK;
  }

  draw() {
    setF(this.screen, this.f);
    const { ctx, W, H, q } = this;
    ctx.clearRect(0, 0, W, H);
    if (!this.fix || this.alpha <= 0.01) return;
    const scr = this.box(this.screen);
    const card = this.box(this.cards[0]);
    ctx.globalAlpha = this.alpha;
    ctx.strokeStyle = PINK;
    ctx.fillStyle = PINK;
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    const below = (text: string, color = PINK) => this.tag(text, scr.l + scr.w / 2, Math.min(scr.b + 22, H - 12), 'center', color);

    switch (this.fix) {
      case 1: {
        // every vertical gap down the results, measured
        const stack = [q.bar, q.count, ...this.cards].map((e) => this.box(e));
        const zoom = this.screen.getBoundingClientRect().width / Math.max(1, this.screen.offsetWidth);
        const x = card.r - 46;
        const beam = (y0: number, y1: number) => {
          if (y1 - y0 < 0.5) return;
          ctx.fillStyle = 'rgba(255,45,117,0.16)';
          ctx.fillRect(scr.l, y0, scr.w, y1 - y0);
          ctx.fillStyle = PINK;
          ctx.beginPath();
          ctx.moveTo(x, y0);
          ctx.lineTo(x, y1);
          ctx.moveTo(x - 5, y0);
          ctx.lineTo(x + 5, y0);
          ctx.moveTo(x - 5, y1);
          ctx.lineTo(x + 5, y1);
          ctx.stroke();
          // on a phone the screen is shown smaller; report the gap at its real size
          this.tag(String(Math.round((y1 - y0) / zoom)), x + 9, (y0 + y1) / 2);
        };
        for (let i = 0; i < stack.length - 1; i++) beam(stack[i].b, stack[i + 1].t);
        beam(stack[stack.length - 1].b, scr.b);
        break;
      }
      case 2: {
        // where each line of text starts
        const rows = [q.count, q.badge, q.title, q.meta, q.list, ...this.cards.slice(1).map((c) => $('[data-role="title"]', c))].map((e) => this.box(e));
        ctx.setLineDash([4, 3]);
        const seen: number[] = [];
        for (const r of rows) {
          const x = Math.round(r.l) + 0.5;
          if (!seen.some((s) => Math.abs(s - x) < 1.5)) {
            seen.push(x);
            ctx.beginPath();
            ctx.moveTo(x, scr.t - 14);
            ctx.lineTo(x, scr.b + 10);
            ctx.stroke();
          }
        }
        ctx.setLineDash([]);
        for (const r of rows) ctx.fillRect(Math.round(r.l) - 2, r.t + r.h / 2 - 2, 5, 5);
        below(seen.length === 1 ? '1 left edge' : `${seen.length} left edges`);
        break;
      }
      case 3: {
        // size and weight of each kind of text in a result
        for (const el of [q.title, q.meta, q.price?.firstElementChild ?? null]) {
          if (!el) continue;
          const b = this.box(el);
          const s = cs(el);
          const right = el === q.price?.firstElementChild;
          this.tag(`${parseFloat(s.fontSize).toFixed(0)} px · ${Math.round(+s.fontWeight)}`, right ? b.l - 8 : b.r + 8, b.t + b.h / 2, right ? 'right' : 'left');
        }
        break;
      }
      case 4: {
        // how many things in one result are asking to be clicked
        let loud = 0;
        [q.b1, q.b2, q.b3].forEach((el, i) => {
          if (!el) return;
          const b = this.box(el);
          const s = cs(el);
          const shown = +s.opacity * (b.w > 6 ? 1 : 0);
          const isLoud = shown > 0.5 && rgba(s.backgroundColor)[3] > 0.5;
          if (isLoud) loud++;
          if (shown < 0.05) return;
          ctx.globalAlpha = this.alpha * shown * (isLoud ? 1 : 0.3);
          ctx.beginPath();
          ctx.arc(b.l + b.w / 2, b.t - 12, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.font = '700 10.5px "Geist Mono", ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(3 - i), b.l + b.w / 2, b.t - 11.5);
          ctx.fillStyle = PINK;
        });
        ctx.globalAlpha = this.alpha;
        below(loud === 1 ? '1 filled button in each result' : `${loud} filled buttons in each result`);
        break;
      }
      case 5: {
        // measured contrast of the grey text against what is behind it
        const pairs: [Element | null, Element][] = [
          [q.meta, this.cards[0]],
          [q.count, this.screen],
        ];
        for (const [el, surface] of pairs) {
          if (!el) continue;
          const b = this.box(el);
          const c = textContrast(el, surface);
          const ok = c >= 4.5;
          this.tag(`${c.toFixed(1)} to 1 ${ok ? 'passes' : 'fails'}`, b.r + 8, b.t + b.h / 2, 'left', ok ? GREEN : PINK);
        }
        break;
      }
      case 6: {
        // every colour doing a job on the screen, side by side
        const picks: number[][] = [];
        const add = (el: Element | null, prop: 'color' | 'backgroundColor') => el && picks.push(rgba(cs(el)[prop]));
        add(q.title, 'color');
        add(q.price?.firstElementChild ?? null, 'color');
        add(q.b1, 'backgroundColor');
        add(q.badge, 'backgroundColor');
        add($('.ps-go', this.screen), 'backgroundColor');
        add($('.ps-logo', this.screen), 'color');
        const uniq: number[][] = [];
        for (const c of picks) if (!uniq.some((u) => Math.hypot(u[0] - c[0], u[1] - c[1], u[2] - c[2]) < 0.06)) uniq.push(c);
        const s = 20;
        const y = Math.min(scr.b + 12, H - 52);
        const x0 = scr.l + scr.w / 2 - (uniq.length * (s + 5) - 5) / 2;
        uniq.forEach((c, i) => {
          ctx.fillStyle = hex(c);
          ctx.fillRect(x0 + i * (s + 5), y, s, s);
          ctx.strokeStyle = 'rgba(0,0,0,0.25)';
          ctx.strokeRect(x0 + i * (s + 5) + 0.5, y + 0.5, s - 1, s - 1);
        });
        ctx.fillStyle = PINK;
        this.tag(`${uniq.length} colours in use`, scr.l + scr.w / 2, y + s + 14, 'center');
        break;
      }
      case 7: {
        // the corner radius of each rounded thing
        const marks: [Element | null, string][] = [
          [this.screen, 'screen'],
          [this.cards[0], 'result'],
          [q.img, 'picture'],
        ];
        marks.forEach(([el, name], i) => {
          if (!el) return;
          const b = this.box(el);
          const r = parseFloat(cs(el).borderTopLeftRadius) || 0;
          const m = Math.max(12, r + 4);
          ctx.strokeStyle = PINK;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(b.l, b.t + m);
          ctx.arcTo(b.l, b.t, b.l + m, b.t, r);
          ctx.lineTo(b.l + m, b.t);
          ctx.stroke();
          ctx.lineWidth = 1;
          this.tag(`${name} ${Math.round(r)}`, i === 0 ? b.l + 18 : b.l + m + 6, i === 0 ? b.t - 12 : b.t + 9);
        });
        break;
      }
      case 8: {
        const b = this.box(q.b1);
        this.tag(this.alive ? 'it responds' : this.f[7] > 0.5 ? 'now hover and press' : 'hover this', b.l + b.w / 2, b.b + 13, 'center', this.alive ? GREEN : PINK);
        break;
      }
    }
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }
}

// ---------------------------------------------------------------------------------------------------------
// The story

/** share of the section's height for the opening and for each fix */
const SPANS = [0.06, ...Array.from({ length: N }, () => 0.94 / N)];

function where(p: number) {
  let start = 0;
  let i = 0;
  for (; i < SPANS.length - 1; i++) {
    if (p < start + SPANS[i]) break;
    start += SPANS[i];
  }
  return { i, k: clamp((p - start) / SPANS[i]) };
}

const WRONG_TYPE: Record<string, string> = {
  meta: 'Keep these details smaller, so the place and the price are easy to spot.',
  list: 'Keep these details smaller, so the place and the price are easy to spot.',
  badge: 'That is a small reassurance. It should stay small.',
  count: 'That is a label for the whole list. Look inside one result.',
  img: 'The picture helps, but it is not text.',
  b1: 'Buttons stay small. The large size is for the place and the price.',
  b2: 'Buttons stay small. The large size is for the place and the price.',
  b3: 'Buttons stay small. The large size is for the place and the price.',
};
const WRONG_ACT: Record<string, string> = {
  b2: 'Saving is useful, but it is not the main thing to do here.',
  b3: 'Sharing matters less than booking on this screen.',
  search: 'They have already searched. This screen is about choosing.',
};

function initStory() {
  const root = $('[data-pl]');
  const stageEl = $('[data-stage]');
  const canvas = $<HTMLCanvasElement>('[data-lines]');
  const screen = $('[data-ps]', stageEl ?? document);
  const mid = $('[data-mid]');
  if (!root || !stageEl || !canvas || !screen || !mid) return;
  const st = new Stage(stageEl, canvas, screen);
  const notes = $$('[data-note]');
  const ticks = $$('[data-tick]');
  const rail = $('[data-rail]');
  const says = notes.map((n) => $('[data-say]', n));
  const done: boolean[] = Array(N).fill(false);
  let cur = -1;

  const say = (j: number, text: string) => {
    const el = says[j + 1];
    if (el) el.textContent = text;
  };
  const marks = () => {
    ticks.forEach((el, k) => {
      el.classList.toggle('done', done[k]);
      el.classList.toggle('now', k + 1 === cur);
    });
    mid.classList.toggle('picking', (cur === 3 && !done[2]) || (cur === 4 && !done[3]));
  };
  const complete = (j: number, text: string) => {
    if (done[j]) return;
    done[j] = true;
    st.to[j] = 1;
    notes[j + 1]?.classList.add('done');
    say(j, text);
    marks();
  };

  // 1. spacing: drag every gap onto the scale
  const gapIn = $<HTMLInputElement>('[data-task="spacing"]');
  gapIn?.addEventListener('input', () => {
    if (done[0]) return;
    const v = +gapIn.value / 100;
    st.to[0] = v;
    if (v >= 0.97) {
      gapIn.value = '100';
      complete(0, 'On the scale. Every gap is now a multiple of 4.');
    } else say(0, 'Not yet. Some gaps are still off the scale.');
  });

  // 2. alignment: a question with one right answer
  $$<HTMLButtonElement>('[data-task="align"] button').forEach((b) =>
    b.addEventListener('click', () => {
      if (done[1]) return;
      if (b.dataset.ok !== undefined) {
        b.classList.add('yes');
        complete(1, 'Yes. One left edge for the text in each result.');
      } else {
        b.classList.add('no');
        say(1, b.dataset.why ?? '');
      }
    }),
  );

  // 3 and 4: click the screen itself
  screen.addEventListener('click', (e) => {
    const role = (e.target as HTMLElement).closest<HTMLElement>('[data-role]')?.dataset.role ?? '';
    if (cur === 3 && !done[2]) {
      if (role === 'title' || role === 'price') complete(2, 'Yes. The place and the price get the big size.');
      else say(2, WRONG_TYPE[role] ?? 'That is the frame around the results. Look inside one result.');
    } else if (cur === 4 && !done[3]) {
      if (role === 'b1') complete(3, 'Yes. Booking is the main thing to do here.');
      else say(3, WRONG_ACT[role] ?? 'That is not a button.');
    }
  });

  // 5. contrast: darken the text until the measured ratio passes
  const conIn = $<HTMLInputElement>('[data-task="contrast"]');
  conIn?.addEventListener('input', () => {
    if (done[4] || !st.q.meta) return;
    st.to[4] = +conIn.value / 100;
    st.f[4] = st.to[4];
    setF(screen, st.f);
    const c = textContrast(st.q.meta, st.cards[0]);
    if (c >= 4.5) {
      conIn.value = '100';
      complete(4, `It passed at ${c.toFixed(1)} to 1. We took it the rest of the way.`);
    } else say(4, `${c.toFixed(1)} to 1. It needs 4.5.`);
  });

  // 6. colour: the visitor picks the one accent
  $$<HTMLButtonElement>('[data-task="colour"] button').forEach((b) =>
    b.addEventListener('click', () => {
      document.documentElement.style.setProperty('--pc-accent', b.value);
      $$('[data-task="colour"] button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      done[5] = false;
      complete(5, 'That is your accent. The buttons, ticks and labels all use it now.');
    }),
  );

  // 7. corners: one radius, chosen by the visitor
  const radIn = $<HTMLInputElement>('[data-task="corners"]');
  radIn?.addEventListener('input', () => {
    const r = +radIn.value;
    document.documentElement.style.setProperty('--pc-r', `${r}px`);
    done[6] = false;
    complete(6, `Screen ${r}, results ${Math.max(0, r - 2)}, pictures ${Math.max(0, r - 6)}. One family.`);
  });

  // 8. states: switch them on, then actually use the button
  let hovered = false;
  const b1 = st.q.b1;
  $('[data-task="states"]')?.addEventListener('click', () => {
    st.to[7] = 1;
    say(7, 'On. Now hover the first Book now button and press it.');
  });
  b1?.setAttribute('tabindex', '0');
  b1?.addEventListener('pointerenter', () => {
    if (cur !== 8 || done[7]) return;
    if (st.to[7] < 1) say(7, 'Nothing happened. Switch states on and try again.');
    else hovered = true;
  });
  b1?.addEventListener('pointerdown', () => {
    if (cur !== 8 || done[7] || st.to[7] < 1) return;
    hovered = true;
    st.alive = true;
    complete(7, 'It lifts on hover and dips on press. Tab to it for the focus ring.');
  });
  void hovered;

  $$<HTMLButtonElement>('[data-skip]').forEach((b) =>
    b.addEventListener('click', () => {
      const j = +(b.dataset.skip ?? 0);
      if (j === 7) st.alive = true;
      complete(j, 'Done for you.');
    }),
  );

  const apply = (p: number) => {
    const { i, k } = where(clamp(p));
    st.fix = i;
    st.alpha = i === 0 ? 0 : clamp(k / 0.06) * clamp((1 - k) / 0.06);
    // anything scrolled past without being done is done for the visitor
    for (let j = 0; j < N; j++) {
      const past = j + 1 < i || (j + 1 === i && k > (FILM ? 0.35 : 0.94));
      if (past && !done[j]) {
        if (j === 7) st.alive = true;
        complete(j, 'Done for you as you scrolled past.');
      }
    }
    if (rail) rail.style.transform = `scaleX(${clamp(p)})`;
    if (i !== cur) {
      cur = i;
      notes.forEach((el, n) => el.classList.toggle('on', n === cur));
      marks();
    }
  };

  // The screen grows as fixes land (more space, larger type). On a short window it would spill over the
  // checklist above it and off the bottom, so scale it to the room it has. Phones size it in CSS.
  const fit = () => {
    if (innerWidth < 900) {
      screen.style.zoom = '';
      return;
    }
    const z = Math.min(1, (mid.clientHeight - 14) / screen.offsetHeight, mid.clientWidth / screen.offsetWidth);
    screen.style.zoom = z < 0.995 ? z.toFixed(3) : '';
  };
  const fitWatch = new ResizeObserver(fit);
  fitWatch.observe(screen);
  fitWatch.observe(mid);
  fit();

  if (FILM) {
    apply(0);
    return { st, apply };
  }
  const measure = () => {
    const r = root.getBoundingClientRect();
    apply(-r.top / Math.max(1, r.height - innerHeight));
  };
  addEventListener('scroll', measure, { passive: true });
  addEventListener('resize', () => {
    st.size();
    measure();
  });
  // a fix in the checklist is a link to its place in the story
  ticks.forEach((el, k) =>
    el.addEventListener('click', () => {
      const r = root.getBoundingClientRect();
      const p = SPANS.slice(0, k + 1).reduce((a, b) => a + b, 0) + SPANS[k + 1] * 0.3;
      scrollTo({ top: scrollY + r.top + p * (r.height - innerHeight), behavior: 'smooth' });
    }),
  );
  runWhileVisible(stageEl, st);
  measure();
  st.draw();
  return { st, apply };
}

// Film. One cue: ['to', progress, seconds] moves the story to a scroll position over that many seconds.
function initFilm(api: NonNullable<ReturnType<typeof initStory>>) {
  const { st, apply } = api;
  let from = 0;
  let to = 0;
  let t0 = 0;
  let dur = 0.001;
  let now = 0;
  const base = st.step.bind(st);
  st.step = () => {
    base();
    now = lerp(from, to, clamp((st.time - t0) / dur));
    apply(now);
  };
  filmRig(st, (c) => {
    if (c[1] !== 'to') return;
    from = now;
    to = c[2] as number;
    t0 = st.time;
    dur = Math.max(0.001, (c[3] as number) ?? 0.001);
  });
}

// ---------------------------------------------------------------------------------------------------------
// The timed test: find the cheapest trip, twice on the messy screen and twice on the tidy one

function initTest() {
  const root = $('[data-test]');
  const arena = $('[data-arena]', root ?? document);
  const screen = $('[data-ps]', arena ?? document);
  const list = $('[data-results]', arena ?? document);
  const start = $<HTMLButtonElement>('[data-test-start]', root ?? document);
  const out = $('[data-test-out]', root ?? document);
  if (!root || !arena || !screen || !list || !start || !out) return;
  const cards = $$('[data-pc]', list);
  // messy, tidy, tidy, messy: so getting used to the task helps both kinds equally
  const ORDER = [0, 1, 1, 0];
  const NAME = ['Messy', 'Tidy'];
  let round = -1;
  let t0 = 0;
  let cheapest: HTMLElement | null = null;
  let times: number[] = [];
  let misses = 0;

  const deal = () => {
    const tidy = ORDER[round];
    setF(screen, Array(N).fill(tidy));
    // three prices at least 30 apart, in a random order on random rows
    const base = 900 + Math.floor(Math.random() * 40) * 10;
    const prices = [base, base + 30 + Math.floor(Math.random() * 12) * 5, base + 120 + Math.floor(Math.random() * 20) * 5].sort(() => Math.random() - 0.5);
    [...cards].sort(() => Math.random() - 0.5).forEach((c) => list.appendChild(c));
    cards.forEach((c, i) => {
      const b = $('[data-price]', c);
      if (b) b.textContent = `€${prices[i].toLocaleString('en-US')}`;
      c.dataset.p = String(prices[i]);
    });
    cheapest = cards[prices.indexOf(Math.min(...prices))];
  };
  const next = () => {
    round++;
    if (round >= ORDER.length) return finish();
    arena.className = 'pl-arena wait';
    out.innerHTML = `<b>Round ${round + 1} of ${ORDER.length}</b>Click the cheapest trip as soon as you see it.`;
    deal();
    setTimeout(() => {
      arena.className = 'pl-arena go';
      t0 = performance.now();
    }, 900);
  };
  const finish = () => {
    arena.className = 'pl-arena idle';
    setF(screen, Array(N).fill(1));
    const avg = (k: number) => {
      const t = times.filter((_, i) => ORDER[i] === k);
      return t.reduce((a, b) => a + b, 0) / t.length / 1000;
    };
    const m = avg(0);
    const t = avg(1);
    const pct = Math.round((1 - t / m) * 100);
    const line = pct >= 5 ? `You took ${pct}% less time on the tidy screen.` : pct <= -5 ? 'You were faster on the messy one this time. Go again and see if it holds.' : 'About the same both ways this time. Go again and see if it holds.';
    const rows = times.map((v, i) => `<tr><td>${NAME[ORDER[i]]}</td><td>${(v / 1000).toFixed(2)} s</td></tr>`).join('');
    out.innerHTML = `<b>${line}</b>Messy: ${m.toFixed(2)} s on average. Tidy: ${t.toFixed(2)} s.${misses ? ` Wrong clicks: ${misses}.` : ''}<table>${rows}</table>`;
    start.disabled = false;
    start.textContent = 'Go again';
  };
  cards.forEach((c) =>
    c.addEventListener('click', () => {
      if (!arena.classList.contains('go')) return;
      if (c !== cheapest) {
        misses++;
        return;
      }
      times.push(performance.now() - t0);
      next();
    }),
  );
  start.addEventListener('click', () => {
    round = -1;
    times = [];
    misses = 0;
    start.disabled = true;
    next();
  });
  setF(screen, Array(N).fill(1));
}

// ---------------------------------------------------------------------------------------------------------
// Switches and a handle that wipes between where the screen started and where it is now

class Bench extends Clock {
  f: F = Array(N).fill(1);
  to: F = Array(N).fill(1);
  constructor(private screen: HTMLElement) {
    super();
  }
  protected update() {
    this.f = this.f.map((v, i) => (this.reduce || Math.abs(this.to[i] - v) < 0.002 ? this.to[i] : v + (this.to[i] - v) * 0.16));
  }
  draw() {
    setF(this.screen, this.f);
  }
}

function initBench() {
  const root = $('[data-sandbox]');
  const wipe = $('[data-wipe]');
  const after = $('[data-after] [data-ps]');
  const before = $('[data-before] [data-ps]');
  if (!root || !wipe || !after || !before) return;
  setF(before, Array(N).fill(0));
  const bench = new Bench(after);
  $$('[data-role="b1"]', after).forEach((b) => b.setAttribute('tabindex', '0'));
  const switches = $$<HTMLButtonElement>('[data-fix]', root);
  const sync = () => switches.forEach((b, i) => b.setAttribute('aria-checked', String(bench.to[i] === 1)));
  switches.forEach((b, i) =>
    b.addEventListener('click', () => {
      bench.to[i] = bench.to[i] ? 0 : 1;
      sync();
    }),
  );
  $('[data-fix-all]', root)?.addEventListener('click', () => {
    const on = bench.to.some((v) => !v);
    bench.to = Array(N).fill(on ? 1 : 0);
    sync();
  });

  const handle = $<HTMLButtonElement>('[data-handle]', wipe);
  let w = mobile() ? 0.3 : 0.5;
  const place = (v: number) => {
    w = clamp(v, 0.04, 0.96);
    wipe.style.setProperty('--w', `${(w * 100).toFixed(2)}%`);
    handle?.setAttribute('aria-valuenow', String(Math.round(w * 100)));
  };
  place(w);
  let drag = false;
  handle?.addEventListener('pointerdown', (e) => {
    drag = true;
    handle.setPointerCapture(e.pointerId);
  });
  handle?.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = wipe.getBoundingClientRect();
    place((e.clientX - r.left) / r.width);
  });
  handle?.addEventListener('pointerup', () => (drag = false));
  handle?.addEventListener('pointercancel', () => (drag = false));
  handle?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') place(w - 0.04);
    if (e.key === 'ArrowRight') place(w + 0.04);
  });
  runWhileVisible(wipe, bench);
  bench.draw();
}

// The checklist: copy it as plain text
function initSheet() {
  const btn = $<HTMLButtonElement>('[data-copy]');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const text = $$('[data-rule]')
      .map((li, i) => `${i + 1}. ${$('b', li)?.textContent?.trim()} ${$('span', li)?.textContent?.trim()}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = 'Copied';
    } catch {
      btn.textContent = 'Select the list and copy it';
    }
    setTimeout(() => (btn.textContent = 'Copy the checklist'), 2200);
  });
}

const story = initStory();
if (FILM && story) initFilm(story);
else {
  initTest();
  initBench();
  initSheet();
}
