// Page behaviour for /lab/cost. The story is scrubbed by the scroll: how far down the section you are decides
// how much of the receipt has printed, how much of the month is on the spike and which savings are switched
// on, so it runs forwards and backwards under your hand. The sandbox plays the same picture on the clock.
import { DEFAULTS, price, perMonth, perRequest, perSolved, cents, dollars, type Receipt, type Settings } from './bill';
import { Till, rowCount, type View } from './till';
import { ease, clamp, lerp, Spring } from '../kit/clock';
import { $, $$, mobile, FILM, runWhileVisible } from '../kit/story';
import { filmRig } from '../kit/film';

// ---------------------------------------------------------------------------------------------------------
// The story

const PLAIN: Partial<Settings> = {};
const RETRY: Partial<Settings> = { retry: 0.1 };
const CACHE: Partial<Settings> = { ...RETRY, cache: true };
const TRIM: Partial<Settings> = { ...CACHE, trim: true };
const ROUTE: Partial<Settings> = { ...TRIM, model: 'route' };
const ROWS = rowCount(price());

/** One caption's part of the scroll: what changes while the caption is up. */
interface Part {
  /** share of the section's height */
  span: number;
  from: Partial<Settings>;
  to: Partial<Settings>;
  printed: [number, number];
  retry: [number, number];
  pile: [number, number];
}
const still = (span: number, set: Partial<Settings>, printed: [number, number], pile: [number, number] = [0, 0]): Part => ({ span, from: set, to: set, printed, retry: [0, 0], pile });
const PARTS: Part[] = [
  still(0.06, PLAIN, [0, 1]),
  still(0.09, PLAIN, [1, 3]),
  still(0.1, PLAIN, [3, ROWS - 2]),
  still(0.08, PLAIN, [ROWS - 2, ROWS - 1]),
  still(0.08, PLAIN, [ROWS - 1, ROWS]),
  still(0.1, PLAIN, [ROWS, ROWS], [0, 1]),
  { span: 0.11, from: PLAIN, to: RETRY, printed: [ROWS, ROWS], retry: [0, 1], pile: [1, 1] },
  { span: 0.1, from: RETRY, to: CACHE, printed: [ROWS, ROWS], retry: [1, 0], pile: [1, 1] },
  { span: 0.09, from: CACHE, to: TRIM, printed: [ROWS, ROWS], retry: [0, 0], pile: [1, 1] },
  { span: 0.1, from: TRIM, to: ROUTE, printed: [ROWS, ROWS], retry: [0, 0], pile: [1, 1] },
  still(0.09, ROUTE, [ROWS, ROWS], [1, 1]),
];

const SCALE = Math.max(...price().lines.map((l) => l.cost));
const MONTH = perMonth();
const receipts = new Map<string, Receipt>();
function receipt(set: Partial<Settings>) {
  const key = JSON.stringify(set);
  let r = receipts.get(key);
  if (!r) receipts.set(key, (r = price(set)));
  return r;
}

/** Everything the story shows at scroll progress p (0..1). */
function scene(p: number) {
  let start = 0;
  let i = 0;
  for (; i < PARTS.length - 1; i++) {
    if (p < start + PARTS[i].span) break;
    start += PARTS[i].span;
  }
  const part = PARTS[i];
  const k = clamp((p - start) / part.span);
  // hold at both ends so the caption can be read with the picture at rest
  const raw = clamp((k - 0.1) / 0.72);
  const t = ease(raw);
  const a = receipt(part.from);
  const b = receipt(part.to);
  // the second attempt is torn off early in the step after it
  const retry = part.retry[0] > part.retry[1] ? 1 - ease(clamp(raw * 2.5)) : lerp(part.retry[0], part.retry[1], t);
  const month = lerp(perMonth(part.from), perMonth(part.to), t);
  const view: View = {
    a,
    b,
    mix: t,
    // printing runs at an even speed, row after row
    printed: lerp(part.printed[0], part.printed[1], raw),
    retry,
    pile: lerp(part.pile[0], part.pile[1], raw),
    ratio: month / MONTH,
    scale: SCALE,
  };
  return { i, view, once: lerp(a.total, b.total, t) * (1 + retry), month };
}

interface Meter {
  once: HTMLElement | null;
  month: HTMLElement | null;
  row: HTMLElement | null;
}
function meter(m: Meter, once: number, month: number, pile: number) {
  if (m.once) m.once.textContent = `${cents(once)}¢`;
  if (m.month) m.month.textContent = `$${dollars(month)}`;
  if (m.row) m.row.style.opacity = String(clamp(pile * 4));
}

function initStory() {
  const root = $('[data-ct]');
  const stage = $('[data-stage]');
  const canvas = $<HTMLCanvasElement>('[data-canvas]');
  if (!root || !stage || !canvas) return;
  const till = new Till(canvas);
  const caps = $$('[data-part]');
  const rail = $('[data-rail]');
  const m: Meter = { once: $('[data-once]'), month: $('[data-month]'), row: $('[data-month-row]') };
  let p = 0;
  let cur = -1;

  const insets = () => {
    const side = Math.max(18, (innerWidth - 1102) / 2);
    till.inset = FILM
      ? mobile()
        ? { l: 16, r: 16, t: 290, b: 130 }
        : { l: innerWidth * 0.4, r: 90, t: 70, b: 60 }
      : mobile()
        ? { l: 12, r: 12, t: 128, b: Math.round(innerHeight * 0.38) }
        : { l: side + Math.min(340, innerWidth * 0.28) + 40, r: side + 30, t: 150, b: 60 };
  };

  const apply = (to: number, snap = false) => {
    p = clamp(to);
    const s = scene(p);
    till.view = s.view;
    // the spike gets its room one step before the first sheet lands, so the camera has settled by then
    till.roomForPile = s.i >= 4;
    till.frame(snap);
    meter(m, s.once, s.month, s.view.pile);
    if (rail) rail.style.transform = `scaleX(${p})`;
    if (s.i !== cur) {
      cur = s.i;
      caps.forEach((el, k) => el.classList.toggle('on', k === cur));
    }
  };
  insets();

  if (!FILM) {
    const measure = (snap = false) => {
      const r = root.getBoundingClientRect();
      apply(-r.top / Math.max(1, r.height - innerHeight), snap);
    };
    addEventListener('scroll', () => measure(), { passive: true });
    addEventListener('resize', () => {
      insets();
      till.resize();
      measure(true);
    });
    runWhileVisible(stage, till);
    measure(true);
    till.draw();
  } else apply(0, true);
  return { till, apply };
}

// ---------------------------------------------------------------------------------------------------------
// Film. One cue: ['to', progress, seconds] moves the story to a scroll position over that many seconds.

function initFilm(api: NonNullable<ReturnType<typeof initStory>>) {
  const { till, apply } = api;
  let from = 0;
  let to = 0;
  let t0 = 0;
  let dur = 0.001;
  let now = 0;
  till.onStep = () => {
    now = lerp(from, to, clamp((till.time - t0) / dur));
    apply(now);
  };
  filmRig(till, (c) => {
    const [, what, a, b] = c;
    if (what !== 'to') return;
    from = now;
    to = a as number;
    t0 = till.time;
    dur = Math.max(0.001, (b as number) ?? 0.001);
  });
}

// ---------------------------------------------------------------------------------------------------------
// The sandbox

const PER_DAY = [100, 500, 1000, 5000, 10000, 50000, 100000];

function initSandbox() {
  const root = $('[data-sandbox]');
  const canvas = $<HTMLCanvasElement>('[data-sb-canvas]');
  const stage = $('[data-sb-stage]');
  if (!root || !canvas || !stage) return;
  const till = new Till(canvas);
  till.roomForPile = true;
  const set: Settings = { ...DEFAULTS, rates: { ...DEFAULTS.rates } };
  const slip = $('[data-sb-slip]')!;
  const sums = $('[data-sb-sums]')!;

  let a = price(set);
  let b = a;
  let mixAt = -9;
  let printAt = 0;
  const ratio = new Spring(1, 1, 90, 17);
  /** the month with every saving off and no retries, at the visitor's rates and volume */
  const plain = () => ({ ...set, model: 'large' as const, cache: false, trim: false, retry: 0 });

  const view = (): View => {
    const rows = rowCount(b);
    return {
      a,
      b,
      mix: till.reduce ? 1 : ease(clamp((till.time - mixAt) / 0.55)),
      printed: till.reduce ? rows : clamp((till.time - printAt) / 0.3, 0, rows),
      retry: 0,
      pile: 1,
      ratio: ratio.x,
      scale: Math.max(...price(plain()).lines.map((l) => l.cost)),
    };
  };

  const paint = () => {
    const r = price(set);
    slip.innerHTML = r.lines
      .map(
        (l) =>
          `<li class="${l.key === r.top ? 'top' : ''}"><span>${l.label}${l.tag ? ` <i>${l.tag.toLowerCase()}</i>` : ''}</span><em>${l.tokens.toLocaleString('en-US')} tok</em><b>${cents(l.cost)}¢</b></li>`,
      )
      .join('');
    const month = perMonth(set);
    const before = perMonth(plain());
    const saved = before > 0 ? Math.round((1 - month / before) * 100) : 0;
    sums.innerHTML =
      `<li><span>One attempt</span><b>${cents(r.total)}¢</b></li>` +
      `<li><span>One request, retries included</span><b>${cents(perRequest(set))}¢</b></li>` +
      `<li><span>A month at ${set.perDay.toLocaleString('en-US')} a day</span><b>$${dollars(month)}</b></li>` +
      `<li><span>Against no savings ($${dollars(before)})</span><b>${saved === 0 ? 'the same' : saved > 0 ? `${saved}% less` : `${-saved}% more`}</b></li>` +
      `<li class="top"><span>Per solved request</span><b>${cents(perSolved(set))}¢</b></li>`;
  };

  /** Something changed: move from the receipt on screen to the new one. */
  const change = () => {
    a = { ...b, lines: b.lines.map((l, i) => ({ ...l, cost: lerp(a.lines[i].cost, l.cost, view().mix) })), total: lerp(a.total, b.total, view().mix) };
    b = price(set);
    mixAt = till.time;
    const before = perMonth(plain());
    ratio.to = before > 0 ? perMonth(set) / before : 1;
    if (till.reduce) ratio.snap();
    paint();
  };

  till.onStep = () => {
    ratio.step();
    till.view = view();
    till.frame();
  };

  const radios = (attr: string, pick: (v: string) => void) =>
    $$<HTMLButtonElement>(`[${attr}]`, root).forEach((el) =>
      el.addEventListener('click', () => {
        $$(`[${attr}]`, root).forEach((x) => x.setAttribute('aria-checked', String(x === el)));
        pick(el.getAttribute(attr)!);
        change();
      }),
    );
  radios('data-sb-model', (v) => (set.model = v as Settings['model']));
  for (const key of ['cache', 'trim'] as const) {
    const el = $<HTMLButtonElement>(`[data-sb-${key}]`, root);
    el?.addEventListener('click', () => {
      set[key] = !set[key];
      el.setAttribute('aria-checked', String(set[key]));
      change();
    });
  }
  const range = (name: string, use: (n: number) => string) => {
    const el = $<HTMLInputElement>(`[data-sb-${name}]`, root);
    const out = $(`[data-sb-${name}-out]`, root);
    const read = () => {
      if (!el) return;
      const text = use(+el.value);
      if (out) out.textContent = text;
    };
    el?.addEventListener('input', () => {
      read();
      change();
    });
    read();
  };
  range('retry', (n) => ((set.retry = n / 100), `${n}%`));
  range('day', (n) => ((set.perDay = PER_DAY[n]), PER_DAY[n].toLocaleString('en-US')));
  range('solved', (n) => ((set.solved = n / 100), `${n}%`));
  $$<HTMLInputElement>('[data-sb-rate]', root).forEach((el) =>
    el.addEventListener('input', () => {
      const n = parseFloat(el.value);
      if (!Number.isFinite(n) || n < 0) return;
      set.rates[el.dataset.sbRate as keyof Settings['rates']] = n;
      change();
    }),
  );
  $('[data-sb-print]', root)?.addEventListener('click', () => (printAt = till.time));

  const insets = () => (till.inset = mobile() ? { l: 8, r: 8, t: 16, b: 12 } : { l: 30, r: 30, t: 26, b: 22 });
  insets();
  // start with the receipt already out
  printAt = -99;
  till.view = view();
  till.frame(true);
  runWhileVisible(stage, till);
  addEventListener('resize', () => {
    insets();
    till.resize();
  });
  paint();
  till.draw();
}

const storyApi = initStory();
if (FILM && storyApi) initFilm(storyApi);
else initSandbox();
// for film capture, the card image and debugging
(window as unknown as Record<string, unknown>).__cost = { storyApi };
