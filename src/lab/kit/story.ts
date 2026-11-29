// What every lab page shares outside the scene: small DOM helpers, the layout numbers the scenes frame
// against, and the scroll story (a pinned stage with step cards scrolling over it).

import type { Clock } from './clock';

export const $ = <T extends HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel);
export const $$ = <T extends HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];
export const mobile = () => innerWidth < 900;
/** right edge of the story's text column, in px from the left of the viewport */
export const textEdge = () => Math.max(18, (innerWidth - 1102) / 2) + Math.min(430, innerWidth * 0.36);
/** `?film` on the URL: the scene alone, driven by the capture script */
export const FILM = new URLSearchParams(location.search).has('film');
if (FILM) document.documentElement.classList.add('film');

export function esc(s: string) {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
}

/** Thousands separators, fixed decimals. */
export function fmt(n: number, digits = 0) {
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Clear area for a scene beside the story's text column (or above the card on a phone). */
export function storyInset() {
  return FILM
    ? mobile()
      ? { l: 16, r: 16, t: 300, b: 150 }
      : { l: innerWidth * 0.48, r: 120, t: 130, b: 120 }
    : mobile()
      ? { l: 14, r: 14, t: 86, b: Math.round(innerHeight * 0.4) }
      : { l: textEdge() + 110, r: 150, t: 170, b: 130 };
}

export interface StoryOpts {
  /** the pinned stage; the scene runs only while it is on screen */
  stage: HTMLElement;
  scene: Clock;
  /**
   * Show step i. `forward` is true when the visitor scrolled down from the step before: play the step's
   * beats. Otherwise (a jump, scrolling up, first paint) put the finished state up; `instant` means with no
   * motion at all (first paint, film).
   */
  show: (i: number, forward: boolean, instant: boolean) => void;
  /** Optional viewport position of the active card, in px. */
  focusY?: () => number;
  onResize?: () => void;
}

/**
 * Wire the step cards ([data-step]) to the scene. The card crossing the focus line is the current step.
 * Returns goto() so film mode and tests can drive the same steps.
 */
export function scrollStory(o: StoryOpts) {
  let cur = -1;
  const goto = (i: number, instant = false) => {
    if (i === cur) return;
    const forward = i === cur + 1 && !instant && !o.scene.reduce;
    cur = i;
    o.scene.cancel();
    o.show(i, forward, instant);
  };
  if (FILM) {
    goto(0, true);
    return { goto, current: () => cur };
  }
  const stepEls = $$('[data-step]');
  const showIntersecting = (entries: IntersectionObserverEntry[]) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const i = stepEls.indexOf(e.target as HTMLElement);
      stepEls.forEach((el, k) => el.classList.toggle('on', k === i));
      goto(i);
    }
  };
  let io: IntersectionObserver | undefined;
  function observeSteps() {
    const y = o.focusY?.();
    const rootMargin = y === undefined
      ? '-48% 0px -48% 0px'
      : `-${Math.max(0, y - 8)}px 0px -${Math.max(0, innerHeight - y - 8)}px 0px`;
    io?.disconnect();
    const observer = new IntersectionObserver(showIntersecting, { rootMargin });
    stepEls.forEach((el) => observer.observe(el));
    io = observer;
  }
  observeSteps();
  runWhileVisible(o.stage, o.scene);
  addEventListener('resize', () => {
    if (o.focusY) observeSteps();
    o.onResize?.();
  });
  goto(0, true);
  stepEls[0]?.classList.add('on');
  o.scene.draw();
  return { goto, current: () => cur };
}

/** Start the scene's clock while `el` is on screen and stop it when it leaves. */
export function runWhileVisible(el: HTMLElement, scene: Clock) {
  new IntersectionObserver(([e]) => (e.isIntersecting ? scene.start() : scene.stop())).observe(el);
}

/** Restart a CSS entrance animation on an element. */
export function replay(el: HTMLElement, cls = 'in') {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/** Put a speech bubble above the point (x, y) of a stage `w` px wide, kept inside it, its tail on the point.
    `lean` is how far along the bubble the point sits (0 = left edge, 1 = right edge). */
export function placeBubble(bubble: HTMLElement, x: number, y: number, w: number, lean: number) {
  const bw = bubble.offsetWidth;
  const left = Math.max(12, Math.min(w - bw - 12, x - bw * lean));
  bubble.style.transform = `translate(${Math.round(left)}px, ${Math.round(y)}px) translateY(-100%) translateY(-14px)`;
  bubble.style.setProperty('--tail', `${Math.round(Math.max(16, Math.min(bw - 16, x - left)))}px`);
}
