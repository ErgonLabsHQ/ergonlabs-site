// Page behaviour for /lab/arrival: the entrance and the field that lives behind the page.
import { World, T_PULL } from './world';
import { $, FILM } from '../kit/story';
import { filmRig } from '../kit/film';
import { clamp } from './fx';

const root = document.documentElement;

// ---------------------------------------------------------------------------------------------------------
// The world

function initWorld() {
  const garden = $<HTMLCanvasElement>('[data-garden]');
  const over = $<HTMLCanvasElement>('[data-over]');
  const main = $('[data-arrival]');
  if (!garden || !over || !main) return;
  const world = new World(garden, over);

  const lock = (on: boolean) => root.classList.toggle('ar-lock', on);
  const begin = () => {
    scrollTo(0, 0);
    root.classList.remove('ar-live');
    lock(true);
    world.play();
    // the page's own words come in with the burst
    world.after(T_PULL + 0.15, () => root.classList.add('ar-live'));
  };
  world.onIntroEnd = () => lock(false);

  if (world.reduce) {
    world.settle();
    root.classList.add('ar-live');
  } else begin();

  // any key or click skips the entrance
  const skip = () => world.playing && world.skip();
  addEventListener('keydown', skip);
  addEventListener('pointerdown', skip);

  addEventListener('pointermove', (e) => (world.pointer = { x: e.clientX, y: e.clientY }), { passive: true });
  document.addEventListener('pointerleave', () => (world.pointer = null));
  addEventListener('click', (e) => {
    if (world.playing || world.reduce) return;
    const t = e.target as HTMLElement;
    if (t.closest('a, button, input, label, .ar-card, .nav, .closing, .foot')) return;
    world.drop(e.clientX, e.clientY);
  });

  const measure = () => {
    const r = main.getBoundingClientRect();
    world.scroll = clamp(-r.top / Math.max(1, r.height - innerHeight));
  };
  addEventListener('scroll', measure, { passive: true });
  addEventListener('resize', () => {
    world.resize();
    measure();
  });
  measure();

  // Film: the entrance plays by itself; ['drop', x, y] sends a ripple from that point (fractions of the frame).
  if (FILM) filmRig(world, (c) => c[1] === 'drop' && world.drop((c[2] as number) * innerWidth, (c[3] as number) * innerHeight));
  else {
    world.start();
    document.addEventListener('visibilitychange', () => (document.hidden ? world.stop() : world.start()));
  }
  (window as unknown as Record<string, unknown>).__arrival = { world };
}

initWorld();
