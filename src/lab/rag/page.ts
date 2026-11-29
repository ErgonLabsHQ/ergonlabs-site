// Page behaviour for /lab/rag. The story is scrubbed by the scroll: how far down the section you are decides
// how much of the handbook is cut, how far the drawers are out and which slips have reached the stand, so it
// runs forwards and backwards under your hand. The sandbox plays the same picture on the clock.
import { DEFAULTS, HANDBOOK, OLD_PAGE, QUESTIONS, OUTCOME_LABEL, search, grade, type Result, type Settings, type Question } from './library';
import { Cabinet, setsOff, type View } from './cabinet';
import { clamp, lerp } from '../kit/clock';
import { $, $$, esc, mobile, FILM, runWhileVisible, placeBubble } from '../kit/story';
import { filmRig } from '../kit/film';

const SENTS = HANDBOOK.concat(OLD_PAGE);
const seg = (v: number, a: number, b: number) => clamp((v - a) / (b - a));

/** What the model is handed, as a list: the question, the slips that have arrived, then its answer. */
function tape(el: HTMLElement, q: Question, v: View) {
  const items: string[] = [];
  if (v.ask > 0.5) items.push(`<li class="k-user"><span>Customer</span><p>${esc(q.text)}</p></li>`);
  v.res.picked.forEach((id, j) => {
    if (v.fetch < setsOff(j, v.res.picked.length) + 0.45) return;
    const c = v.res.chunks[id];
    const holds = c.sents.some((s) => q.needs.includes(s));
    const text = c.sents.map((s) => (q.needs.includes(s) ? `<mark>${esc(SENTS[s])}</mark>` : esc(SENTS[s]))).join(' ');
    const note = c.stale ? ' · from 2023' : '';
    items.push(`<li class="k-slip${holds ? ' holds' : ''}${c.stale ? ' old' : ''}"><span>Slip ${j + 1} · match ${Math.round(v.res.scores[id] * 100)}%${note}</span><p>${text}</p></li>`);
  });
  if (v.fetch > 0.97) items.push(`<li class="k-answer${v.res.outcome === 'right' ? '' : ' bad'}"><span>Model · ${OUTCOME_LABEL[v.res.outcome].toLowerCase()}</span><p>${esc(v.res.answer)}</p></li>`);
  else if (v.open > 0.5 && !v.res.picked.length) items.push(`<li class="k-answer bad"><span>Search</span><p>No slip matched.</p></li>`);
  const html = items.join('');
  if (el.dataset.h === html) return;
  el.dataset.h = html;
  el.innerHTML = html;
  el.scrollTop = el.scrollHeight;
}

/** The answer above the owl, for screens with no room for the list. */
function bubble(cab: Cabinet, el: HTMLElement | null, text: HTMLElement | null, v: View) {
  if (!el || !text) return;
  const show = v.fetch > 0.97 || (v.open > 0.9 && !v.res.picked.length);
  el.hidden = !show;
  if (!show) return;
  text.textContent = v.res.picked.length ? v.res.answer : 'No slip matched.';
  el.classList.toggle('bad', v.res.outcome !== 'right');
  const [x, y] = cab.owlAt();
  placeBubble(el, x, y, cab.W, 0.75);
}

// ---------------------------------------------------------------------------------------------------------
// The story

const Q = QUESTIONS[0];
const WORDS: Settings = { ...DEFAULTS, mode: 'words' };
const MEANING: Settings = { ...DEFAULTS, mode: 'meaning' };
const BAD_CUT: Settings = { ...MEANING, size: 3 };
const OLD: Settings = { ...MEANING, stale: true };
const BEST: Settings = { size: 4, k: 4, mode: 'both', stale: false };

/** One caption's part of the scroll. */
interface Part {
  /** share of the section's height */
  span: number;
  kind: 'rest' | 'cut' | 'ask' | 'search' | 'swap' | 'recut';
  set: Settings;
  /** what was on screen before, for the steps that put it away first */
  before?: Settings;
}
const PARTS: Part[] = [
  { span: 0.06, kind: 'rest', set: WORDS },
  { span: 0.13, kind: 'cut', set: WORDS },
  { span: 0.08, kind: 'ask', set: WORDS },
  { span: 0.14, kind: 'search', set: WORDS },
  { span: 0.14, kind: 'swap', set: MEANING, before: WORDS },
  { span: 0.16, kind: 'recut', set: BAD_CUT, before: MEANING },
  { span: 0.16, kind: 'recut', set: OLD, before: BAD_CUT },
  { span: 0.13, kind: 'recut', set: BEST, before: OLD },
];

const results = new Map<string, Result>();
function result(set: Settings) {
  const key = JSON.stringify(set);
  let r = results.get(key);
  if (!r) results.set(key, (r = search(Q, set)));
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
  const r = clamp((k - 0.08) / 0.8);
  const now = result(part.set);
  const was = part.before ? result(part.before) : now;
  const base = { needs: Q.needs, cut: 1, ask: 1, open: 0, fetch: 0 };
  let view: View;
  switch (part.kind) {
    case 'rest':
      view = { ...base, res: now, cut: 0, ask: 0 };
      break;
    case 'cut':
      view = { ...base, res: now, cut: r, ask: 0 };
      break;
    case 'ask':
      view = { ...base, res: now, ask: r };
      break;
    case 'search':
      view = { ...base, res: now, open: seg(r, 0, 0.45), fetch: seg(r, 0.45, 1) };
      break;
    case 'swap':
      // put the old result away, then search again
      view = r < 0.3 ? { ...base, res: was, open: 1 - seg(r, 0.1, 0.3), fetch: 1 - seg(r, 0, 0.2) } : { ...base, res: now, open: seg(r, 0.32, 0.6), fetch: seg(r, 0.6, 1) };
      break;
    default:
      // put the old result away, cut the handbook again, then search
      view =
        r < 0.2
          ? { ...base, res: was, open: 1 - seg(r, 0.07, 0.2), fetch: 1 - seg(r, 0, 0.13) }
          : { ...base, res: now, cut: seg(r, 0.2, 0.55), open: seg(r, 0.57, 0.74), fetch: seg(r, 0.74, 1) };
  }
  return { i, view };
}

function initStory() {
  const root = $('[data-rb]');
  const stage = $('[data-stage]');
  const canvas = $<HTMLCanvasElement>('[data-canvas]');
  if (!root || !stage || !canvas) return;
  const cab = new Cabinet(canvas);
  const tapeEl = $('[data-tape]');
  const caps = $$('[data-part]');
  const rail = $('[data-rail]');
  const bub = $('[data-bubble]');
  const bubText = $('[data-bubble-text]');
  let p = 0;
  let cur = -1;
  let view: View | null = null;

  const insets = () => {
    const side = Math.max(18, (innerWidth - 1102) / 2);
    cab.inset = FILM
      ? mobile()
        ? { l: 12, r: 12, t: 300, b: 150 }
        : { l: innerWidth * 0.33, r: 340, t: 90, b: 50 }
      : mobile()
        ? { l: 8, r: 8, t: 150, b: Math.round(innerHeight * 0.4) }
        : { l: side + Math.min(340, innerWidth * 0.28) + 20, r: side + Math.min(270, innerWidth * 0.21) + 20, t: 110, b: 50 };
    cab.frame(true);
  };

  const apply = (to: number) => {
    p = clamp(to);
    const s = scene(p);
    view = s.view;
    cab.view = view;
    if (tapeEl) tape(tapeEl, Q, view);
    if (rail) rail.style.transform = `scaleX(${p})`;
    if (s.i !== cur) {
      cur = s.i;
      caps.forEach((el, k) => el.classList.toggle('on', k === cur));
      stage.classList.toggle('scored', cur === PARTS.length - 1);
    }
  };
  cab.onFrame = () => view && bubble(cab, bub, bubText, view);
  insets();

  if (!FILM) {
    const measure = () => {
      const r = root.getBoundingClientRect();
      apply(-r.top / Math.max(1, r.height - innerHeight));
    };
    addEventListener('scroll', measure, { passive: true });
    addEventListener('resize', () => {
      cab.resize();
      insets();
      measure();
    });
    runWhileVisible(stage, cab);
    measure();
    cab.draw();
  } else apply(0);
  return { cab, apply };
}

// ---------------------------------------------------------------------------------------------------------
// Film. One cue: ['to', progress, seconds] moves the story to a scroll position over that many seconds.

function initFilm(api: NonNullable<ReturnType<typeof initStory>>) {
  const { cab, apply } = api;
  let from = 0;
  let to = 0;
  let t0 = 0;
  let dur = 0.001;
  let now = 0;
  cab.onStep = () => {
    now = lerp(from, to, clamp((cab.time - t0) / dur));
    apply(now);
  };
  filmRig(cab, (c) => {
    const [, what, a, b] = c;
    if (what !== 'to') return;
    from = now;
    to = a as number;
    t0 = cab.time;
    dur = Math.max(0.001, (b as number) ?? 0.001);
  });
}

// ---------------------------------------------------------------------------------------------------------
// The sandbox

function initSandbox() {
  const root = $('[data-sandbox]');
  const canvas = $<HTMLCanvasElement>('[data-sb-canvas]');
  const stage = $('[data-sb-stage]');
  if (!root || !canvas || !stage) return;
  const cab = new Cabinet(canvas);
  const log = $('[data-sb-log]')!;
  const board = $('[data-sb-board]')!;
  const tally = $('[data-sb-tally]')!;
  const bub = $('[data-sb-bubble]');
  const bubText = $('[data-sb-bubble-text]');
  const set: Settings = { ...DEFAULTS };
  let q = QUESTIONS[0];
  let was: Result = search(q, set);
  let now: Result = was;
  let wasNeeds = q.needs;
  let t0 = -99;
  let recut = false;

  const view = (): View => {
    const e = cab.reduce ? 99 : cab.time - t0;
    const done = { needs: q.needs, cut: 1, ask: 1, open: 0, fetch: 0 };
    if (e < 0.3) return { ...done, res: was, needs: wasNeeds, open: 1 - seg(e, 0.1, 0.3), fetch: 1 - seg(e, 0, 0.2) };
    const s = recut ? 1.1 : 0;
    return { ...done, res: now, cut: recut ? seg(e, 0.3, 0.3 + s) : 1, open: seg(e, 0.35 + s, 0.8 + s), fetch: seg(e, 0.8 + s, 1.55 + s) };
  };

  const score = () => {
    const g = grade(set);
    tally.textContent = `${g.right} of ${g.of}`;
    board.innerHTML = QUESTIONS.map(
      (x, i) => `<button type="button" role="radio" aria-checked="${x === q}" data-sb-q="${i}" class="${g.rows[i] === 'right' ? 'ok' : 'no'}"><i></i>${esc(x.short)}</button>`,
    ).join('');
  };

  /** Something changed: put the old result away, cut again if the slips changed, then search. */
  const change = (cutAgain: boolean) => {
    was = view().res;
    wasNeeds = view().needs;
    now = search(q, set);
    recut = cutAgain;
    t0 = cab.time;
    score();
  };

  let v = view();
  cab.onStep = () => {
    v = view();
    cab.view = v;
    tape(log, q, v);
  };
  cab.onFrame = () => bubble(cab, bub, bubText, v);

  board.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-sb-q]');
    if (!b) return;
    q = QUESTIONS[+b.dataset.sbQ!];
    change(false);
  });
  $$<HTMLButtonElement>('[data-sb-mode]', root).forEach((el) =>
    el.addEventListener('click', () => {
      $$('[data-sb-mode]', root).forEach((x) => x.setAttribute('aria-checked', String(x === el)));
      set.mode = el.dataset.sbMode as Settings['mode'];
      change(false);
    }),
  );
  const range = (name: 'size' | 'k', cutAgain: boolean) => {
    const el = $<HTMLInputElement>(`[data-sb-${name}]`, root);
    const out = $(`[data-sb-${name}-out]`, root);
    el?.addEventListener('input', () => {
      set[name] = +el.value;
      if (out) out.textContent = el.value;
      change(cutAgain);
    });
  };
  range('size', true);
  range('k', false);
  const old = $<HTMLButtonElement>('[data-sb-stale]', root);
  old?.addEventListener('click', () => {
    set.stale = !set.stale;
    old.setAttribute('aria-checked', String(set.stale));
    change(true);
  });

  const insets = () => {
    cab.inset = mobile() ? { l: 6, r: 6, t: 70, b: 10 } : { l: 24, r: 24, t: 60, b: 16 };
    cab.frame(true);
  };
  insets();
  cab.view = v;
  tape(log, q, v);
  score();
  runWhileVisible(stage, cab);
  addEventListener('resize', () => {
    cab.resize();
    insets();
  });
  cab.draw();
}

const storyApi = initStory();
if (FILM && storyApi) initFilm(storyApi);
else initSandbox();
// for film capture, the card image and debugging
(window as unknown as Record<string, unknown>).__rag = { storyApi };
