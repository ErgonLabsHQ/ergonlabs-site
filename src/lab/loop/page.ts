// Page behaviour for /lab/agent-loop. The story is scrubbed by the scroll: how far down the section you are
// decides where the comet is on the spiral, so it runs forwards and backwards under your hand. The sandbox
// plays the same picture on the clock, one stage of the loop at a time.
import { Run, build, KIND_LABEL, DEFAULTS, type Settings, type ToolName } from './agent';
import { Ring, pose, type View } from './ring';
import { ease, clamp, lerp } from '../kit/clock';
import { $, $$, esc, fmt, mobile, FILM, runWhileVisible, placeBubble } from '../kit/story';
import { filmRig } from '../kit/film';

/** The transcript beside the spiral: every entry so far, the newest one typed out as far as it has arrived. */
function tape(el: HTMLElement, run: Run, typing: boolean, live: number, wait = '') {
  const n = run.entries.length;
  const items = run.entries.map((e, i) => {
    const text = typing && i === n - 1 ? e.text.slice(0, Math.round(e.text.length * live)) : e.text;
    const lap = e.lap && (e.kind === 'call' || e.kind === 'answer') ? ` · call ${e.lap}` : '';
    return `<li class="k-${e.kind}"><span>${KIND_LABEL[e.kind]}${lap} · ${e.toks.length}</span><p>${esc(text) || '&nbsp;'}</p></li>`;
  });
  if (wait) items.push(`<li class="k-wait"><span>App</span><p>${esc(wait)}</p></li>`);
  const html = items.join('');
  if (el.dataset.h === html) return;
  el.dataset.h = html;
  el.innerHTML = html;
  el.scrollTop = el.scrollHeight;
}

interface Hud {
  mid: HTMLElement | null;
  read: HTMLElement | null;
  pips: HTMLElement | null;
  bubble: HTMLElement | null;
  bubbleText: HTMLElement | null;
}
/** The numbers in the middle of the spiral and the answer where it leaves. */
function hud(ring: Ring, h: Hud, v: View, read: number) {
  if (h.mid) h.mid.style.transform = `translate(${Math.round(ring.cx)}px, ${Math.round(ring.cy)}px) translate(-50%, -50%)`;
  if (h.read) h.read.textContent = fmt(Math.round(read));
  if (h.pips) {
    const key = `${v.run.set.cap}:${v.run.laps}:${v.run.end}`;
    if (h.pips.dataset.k !== key) {
      h.pips.dataset.k = key;
      h.pips.innerHTML = Array.from({ length: v.run.set.cap }, (_, i) => `<i class="${i < v.run.laps ? (v.run.end === 'cap' ? 'cap' : 'on') : ''}"></i>`).join('');
    }
  }
  if (h.bubble && h.bubbleText) {
    const out = ring.exit();
    const stop = v.run.end === 'cap' && v.live > 0.5;
    const show = (!!out && v.live > 0.55) || stop;
    h.bubble.hidden = !show;
    if (show) {
      h.bubbleText.textContent = v.run.last().text;
      h.bubble.classList.toggle('bad', stop);
      const [x, y] = out ?? ring.at(v.u);
      placeBubble(h.bubble, x, y - 6, ring.W, 0.8);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------
// The story

/** One caption's part of the scroll: which run, and which stages of it play while the caption is up. */
interface Part {
  set: Partial<Settings>;
  from: number;
  upto: number;
  /** share of the section's height */
  span: number;
}
// Stages of the plain run: 1 the request, then (write, run, result) for each of the three tools, then the answer.
const FLAKY: Partial<Settings> = { broken: 'refund_policy', once: true };
const GATED: Partial<Settings> = { approve: true };
const PARTS: Part[] = [
  { set: {}, from: 0, upto: 0, span: 0.06 },
  { set: {}, from: 0, upto: 1, span: 0.08 },
  { set: {}, from: 1, upto: 2, span: 0.09 },
  { set: {}, from: 2, upto: 3, span: 0.09 },
  { set: {}, from: 3, upto: 4, span: 0.09 },
  { set: {}, from: 4, upto: 10, span: 0.2 },
  { set: {}, from: 10, upto: 11, span: 0.09 },
  { set: FLAKY, from: 4, upto: 10, span: 0.15 },
  { set: GATED, from: 7, upto: 12, span: 0.15 },
];

const cache = new Map<string, Run>();
function at(set: Partial<Settings>, n: number) {
  const key = JSON.stringify(set) + n;
  let r = cache.get(key);
  if (!r) cache.set(key, (r = build(set, n)));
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
  const s = part.from + (part.upto - part.from) * clamp((k - 0.1) / 0.72);
  const n = Math.min(Math.floor(s + 1e-6), part.upto);
  const f = n >= part.upto ? 0 : s - n;
  const a = at(part.set, n);
  const b = f > 0 ? at(part.set, n + 1) : a;
  const typing = b.entries.length > a.entries.length;
  const view: View = { run: b, u: lerp(pose(a), pose(b), ease(f)), live: f > 0 ? f : 1 };
  // a short dip to black where the story switches to a different run
  const edge = Math.min(k, 1 - k) * part.span;
  const cut = (i >= 6 && k > 0.5 && i < PARTS.length - 1) || (i >= 7 && k < 0.5);
  return { i, view, typing, read: lerp(a.read, b.read, f), fade: cut ? clamp(edge / 0.008) : 1 };
}

function initStory() {
  const root = $('[data-rg]');
  const stage = $('[data-stage]');
  const canvas = $<HTMLCanvasElement>('[data-canvas]');
  if (!root || !stage || !canvas) return;
  const ring = new Ring(canvas);
  const tapeEl = $('[data-tape]');
  const caps = $$('[data-part]');
  const rail = $('[data-rail]');
  const h: Hud = { mid: $('[data-mid]'), read: $('[data-read]'), pips: $('[data-pips]'), bubble: $('[data-bubble]'), bubbleText: $('[data-bubble-text]') };
  let p = 0;
  let cur = -1;

  const insets = () => {
    ring.inset = FILM
      ? mobile()
        ? { l: 16, r: 16, t: 250, b: 150 }
        : { l: innerWidth * 0.34, r: 350, t: 70, b: 40 }
      : mobile()
        ? { l: 10, r: 10, t: 96, b: Math.round(innerHeight * 0.36) }
        : { l: Math.max(18, (innerWidth - 1102) / 2) + Math.min(340, innerWidth * 0.28) + 8, r: Math.max(18, (innerWidth - 1102) / 2) + Math.min(270, innerWidth * 0.21) + 8, t: 84, b: 30 };
    ring.layout();
  };
  insets();

  const apply = (to: number) => {
    p = clamp(to);
    const s = scene(p);
    ring.view = s.view;
    canvas.style.opacity = String(s.fade);
    if (tapeEl) tape(tapeEl, s.view.run, s.typing, s.view.live);
    hud(ring, h, s.view, s.read);
    if (rail) rail.style.transform = `scaleX(${p})`;
    if (s.i !== cur) {
      cur = s.i;
      caps.forEach((el, k) => el.classList.toggle('on', k === cur));
    }
  };
  ring.onFrame = () => {
    if (ring.view) hud(ring, h, ring.view, scene(p).read);
  };

  if (!FILM) {
    const measure = () => {
      const r = root.getBoundingClientRect();
      apply(-r.top / Math.max(1, r.height - innerHeight));
    };
    addEventListener('scroll', measure, { passive: true });
    addEventListener('resize', () => {
      ring.resize();
      insets();
      measure();
    });
    runWhileVisible(stage, ring);
    measure();
    ring.draw();
  } else apply(0);
  return { ring, apply };
}

// ---------------------------------------------------------------------------------------------------------
// Film. One cue: ['to', progress, seconds] moves the story to a scroll position over that many seconds.

function initFilm(api: NonNullable<ReturnType<typeof initStory>>) {
  const { ring, apply } = api;
  let from = 0;
  let to = 0;
  let t0 = 0;
  let dur = 0.001;
  let now = 0;
  ring.onStep = () => {
    apply(lerp(from, to, clamp((ring.time - t0) / dur)));
    now = lerp(from, to, clamp((ring.time - t0) / dur));
  };
  filmRig(ring, (c) => {
    const [, what, a, b] = c;
    if (what !== 'to') return;
    from = now;
    to = a as number;
    t0 = ring.time;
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
  const ring = new Ring(canvas);
  const log = $('[data-sb-log]')!;
  const h: Hud = { mid: $('[data-sb-mid]'), read: $('[data-sb-read]'), pips: $('[data-sb-pips]'), bubble: $('[data-sb-bubble]'), bubbleText: $('[data-sb-bubble-text]') };
  const set: Settings = { ...DEFAULTS };
  let run = new Run(set);
  let view: View = { run, u: 0, live: 1 };
  let read = 0;
  let busy = false;
  let typing = false;
  /** the move in progress: from where, to where, and what to do on arrival */
  let move: { u0: number; u1: number; t0: number; dur: number; done: () => void } | null = null;

  const WAIT: Record<string, (t: string) => string> = {
    called: (t) => `About to run ${t}.`,
    gate: () => 'Holding this call until a person decides.',
    ran: (t) => `${t} has answered. Not added to the conversation yet.`,
  };
  const paint = () => {
    tape(log, run, typing, view.live, busy ? '' : (WAIT[run.state]?.(run.tool() ?? '') ?? ''));
    const gate = run.state === 'gate';
    const done = run.state === 'done';
    root.classList.toggle('gated', gate && !busy);
    root.classList.toggle('busy', busy);
    $$<HTMLButtonElement>('[data-sb-step], [data-sb-run]', root).forEach((b) => (b.disabled = done || gate || busy));
  };

  /** Do one stage of the loop and move the comet to where it now belongs. */
  const stage1 = (ev: () => unknown, done: () => void) => {
    const before = run.entries.length;
    ev();
    typing = run.entries.length > before;
    const u1 = pose(run);
    const dist = Math.abs(u1 - view.u);
    const dur = ring.reduce ? 0.001 : Math.max(typing ? 0.55 : 0.3, dist * 1.9);
    view = { run, u: view.u, live: 0 };
    move = { u0: view.u, u1, t0: ring.time, dur, done };
    paint();
  };
  const go = (all: boolean) => {
    if (busy || run.state === 'done' || run.state === 'gate') return;
    busy = true;
    const next = () => {
      if (!all || run.state === 'done' || run.state === 'gate') {
        busy = false;
        paint();
        return;
      }
      stage1(() => run.advance(), next);
    };
    stage1(() => run.advance(), next);
  };

  ring.onStep = () => {
    if (move) {
      const k = clamp((ring.time - move.t0) / move.dur);
      view.u = lerp(move.u0, move.u1, ease(k));
      view.live = k;
      if (typing) paint();
      if (k >= 1) {
        const m = move;
        move = null;
        view.live = 1;
        m.done();
      }
    }
    read += (run.read - read) * 0.14;
    if (Math.abs(run.read - read) < 0.5) read = run.read;
    ring.view = view;
  };
  ring.onFrame = () => hud(ring, h, view, read);

  const restart = () => {
    move = null;
    busy = false;
    typing = false;
    ring.inset = mobile() ? { l: 8, r: 8, t: 14, b: 4 } : { l: 30, r: 30, t: 22, b: 6 };
    ring.layout();
    run = new Run(set);
    run.advance();
    view = { run, u: 0, live: 1 };
    read = 0;
    ring.view = view;
    paint();
  };

  $('[data-sb-step]', root)?.addEventListener('click', () => go(false));
  $('[data-sb-run]', root)?.addEventListener('click', () => go(true));
  $$<HTMLButtonElement>('[data-sb-approve]', root).forEach((b) =>
    b.addEventListener('click', () => {
      if (busy || run.state !== 'gate') return;
      busy = true;
      const next = () => {
        if (run.state === 'done' || run.state === 'gate') {
          busy = false;
          paint();
          return;
        }
        stage1(() => run.advance(), next);
      };
      stage1(() => run.approve(b.dataset.sbApprove === 'yes'), next);
    }),
  );
  $$<HTMLButtonElement>('[data-sb-broken]', root).forEach((b) =>
    b.addEventListener('click', () => {
      set.broken = (b.dataset.sbBroken || null) as ToolName | null;
      $$('[data-sb-broken]', root).forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      root.classList.toggle('breaking', !!set.broken);
      restart();
    }),
  );
  $$<HTMLButtonElement>('[data-sb-once]', root).forEach((b) =>
    b.addEventListener('click', () => {
      set.once = b.dataset.sbOnce === 'yes';
      $$('[data-sb-once]', root).forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      restart();
    }),
  );
  const capIn = $<HTMLInputElement>('[data-sb-cap]', root);
  capIn?.addEventListener('input', () => {
    set.cap = +capIn.value;
    const out = $('[data-sb-cap-out]', root);
    if (out) out.textContent = String(set.cap);
    restart();
  });
  const ask = $<HTMLButtonElement>('[data-sb-ask]', root);
  ask?.addEventListener('click', () => {
    set.approve = !set.approve;
    ask.setAttribute('aria-checked', String(set.approve));
    restart();
  });
  $('[data-sb-reset]', root)?.addEventListener('click', restart);

  runWhileVisible(stage, ring);
  addEventListener('resize', () => {
    ring.resize();
    ring.layout();
  });
  restart();
  ring.draw();
}

const storyApi = initStory();
if (FILM && storyApi) initFilm(storyApi);
else initSandbox();
// for film capture and debugging
(window as unknown as Record<string, unknown>).__loop = { storyApi };
