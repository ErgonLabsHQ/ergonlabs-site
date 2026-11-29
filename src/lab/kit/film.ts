// Film: a lab scene driven by a narration timeline (the piece's film.json) and advanced one video frame at a
// time by the capture scripts (lab-film/render.mjs, frames.mjs). Nothing here depends on the wall clock.
//
// A cue is [offset in seconds from the start of its line, type, ...arguments]. The type 'cap' (chip, heading,
// optional sub line) is handled here: it sets the caption block. Every other type goes to the piece's `run`.

import type { Clock } from './clock';
import { $ } from './story';

export type Cue = [number, string, ...unknown[]];

export function filmRig(scene: Clock, run: (cue: Cue) => void) {
  const capChip = $('[data-cap-chip]');
  const capH = $('[data-cap-h]');
  // the block that holds the heading: other things on a page may carry data-cap too (the token limit does)
  const cap = capH?.closest<HTMLElement>('[data-cap]') ?? null;
  const capSub = $('[data-cap-sub]');
  let queue: { t: number; cue: Cue }[] = [];
  let capAt = -9;
  const play = (c: Cue) => {
    const [, what, a, b, d] = c;
    if (what === 'cap') {
      if (!cap || !capChip || !capH || !capSub) return;
      capChip.textContent = (a as string) ?? '';
      capChip.hidden = !a;
      capH.textContent = (b as string) ?? '';
      capSub.textContent = (d as string) ?? '';
      capSub.hidden = !d;
      capAt = scene.time;
    } else run(c);
  };
  const film = {
    /** line start times in seconds, from the measured narration */
    load(starts: number[], lines: { cues: Cue[] }[]) {
      queue = [];
      lines.forEach((l, i) => l.cues.forEach((cue) => queue.push({ t: starts[i] + cue[0], cue })));
      queue.sort((x, y) => x.t - y.t);
      scene.time = 0;
    },
    /** advance by one video frame (n scene steps), then draw */
    tick(n = 2) {
      for (let i = 0; i < n; i++) {
        while (queue.length && queue[0].t <= scene.time) play(queue.shift()!.cue);
        scene.step();
      }
      if (cap) {
        const k = Math.min(1, Math.max(0, (scene.time - capAt) / 0.45));
        const e = 1 - Math.pow(1 - k, 3);
        cap.style.opacity = String(e);
        cap.style.transform = `translateY(${(1 - e) * 14}px)`;
      }
      scene.draw();
      return scene.time;
    },
  };
  (window as unknown as Record<string, unknown>).__film = film;
  return film;
}
