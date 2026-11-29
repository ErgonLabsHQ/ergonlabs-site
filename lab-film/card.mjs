// Make the 1600x1040 picture for a lab piece: the card on the Lab index and the image shown when its link is
// shared. Opens the page, scrolls to a chosen position, then photographs either the whole screen or a close
// crop around one thing on it, so the subject fills the picture and its text is big enough to read.
//
//   npm run dev                                   (in another terminal)
//   node lab-film/card.mjs <slug> [progress 0..1] [out.png] [wait_ms]
//
// Close crops are set per piece in SHOTS below: `at` is how far through the page's [data-scrub] section (or
// the page) to scroll, `focus` is a function run in the page that returns the box to centre on (in viewport
// px), `hide` is CSS for things to leave out of the picture. A slug with no entry gets the whole screen.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const W = 1600;
const H = 1040;
const SHOTS = {
  rag: {
    at: 0.54,
    hide: '.rg-caps, .rg-side, .rg-rail, .cw-bubble { opacity: 0 !important; }',
    // the cabinet with its drawers out, the owl on top and the stand beside it
    focus: () => {
      const b = window.__rag.storyApi.cab.bounds();
      return { x: b.x - 50, y: b.y - 40, w: b.w + 100, h: b.h + 90 };
    },
  },
  cost: {
    at: 0.5,
    hide: '.rg-caps, .rg-rail, .ct-meter { opacity: 0 !important; }',
    // the till with its receipt, and the month of receipts beside it
    focus: () => {
      const b = window.__cost.storyApi.till.bounds();
      return { x: b.x - 60, y: b.y - 50, w: b.w + 120, h: b.h + 110 };
    },
  },
  'agent-loop': {
    at: 0.6,
    // opacity, not visibility: the caption that is showing sets its own visibility
    hide: '.rg-caps, .rg-side, .rg-rail { opacity: 0 !important; }',
    // the spiral with its owl above and its three tools below
    focus: () => {
      const r = window.__loop.storyApi.ring;
      return { x: r.cx - r.R - 110, y: r.cy - r.R * 1.3 - 70, w: (r.R + 110) * 2, h: r.R * 2.3 + 190 };
    },
  },
  'ugly-to-polished': {
    at: 0.12,
    // the booking screen with its measuring marks
    focus: () => {
      const b = document.querySelector('[data-stage] [data-ps]').getBoundingClientRect();
      return { x: b.left - 30, y: b.top - 34, w: b.width + 60, h: b.height + 78 };
    },
  },
  motion: {
    scrollTo: '[data-exhibit="curve"]',
    wait: 1150,
    // the first exhibit: a curve beside the two squares it moves
    focus: () => {
      const b = document.querySelector('[data-exhibit="curve"]').getBoundingClientRect();
      return { x: b.left - 8, y: b.top - 8, w: b.width + 16, h: b.height + 16 };
    },
  },
  reasoning: {
    scrollTo: '[data-shot-reasoning]',
    wait: 3300,
    hide: '.rs-copy, .rs-stage-bar { visibility: hidden; }',
    focus: () => {
      const b = document.querySelector('[data-reasoning-cover]').getBoundingClientRect();
      // At 40/19×, these CSS coordinates land on whole pixels in the image.
      const w = 760;
      const h = 494;
      const x = 19 * Math.round((b.left + (b.width - w) / 2) / 19);
      const y = 19 * Math.round((b.top + (b.height - h) / 2) / 19);
      return { x, y, w, h };
    },
  },
};

const [slug, atArg, outArg, waitArg] = process.argv.slice(2);
if (!slug) {
  console.error('usage: node lab-film/card.mjs <slug> [progress] [out.png] [wait_ms]');
  process.exit(1);
}
const shot = SHOTS[slug] ?? {};
const at = atArg !== undefined && atArg !== '' ? +atArg : (shot.at ?? 0.5);
const wait = +(waitArg ?? shot.wait ?? 1200);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = outArg || join(root, 'public/lab', `${slug}.png`);
const base = process.env.LAB_BASE ?? 'http://localhost:4321';
const chrome = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--hide-scrollbars', '--force-color-profile=srgb'] });
const page = await browser.newPage();
const view = shot.focus ? { width: 1440, height: 900 } : { width: W, height: H };
await page.setViewport({ ...view, deviceScaleFactor: 1 });
await page.goto(`${base}/lab/${slug}`, { waitUntil: 'networkidle2', timeout: 60000 });
await page.evaluate(() => document.fonts.ready);
await page.addStyleTag({ content: `.nav, .cursor { visibility: hidden !important; } ${shot.hide ?? ''}` });
const place = () =>
  page.evaluate(
    (p, sel) => {
      if (sel) return document.querySelector(sel).scrollIntoView({ block: 'center' });
      const el = document.querySelector('[data-scrub]') ?? document.body;
      const r = el.getBoundingClientRect();
      scrollTo(0, scrollY + r.top + p * (r.height - innerHeight));
    },
    at,
    shot.scrollTo ?? null,
  );
await place();
await sleep(500);

if (!shot.focus) {
  await sleep(wait);
  await page.screenshot({ path: out });
} else {
  // widen or heighten the box to the picture's shape, then photograph it at the density that gives 1600x1040
  const b = await page.evaluate(shot.focus);
  const k = W / H;
  const w = Math.max(b.w, b.h * k);
  const h = w / k;
  const clip = { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, width: w, height: h };
  if (process.env.CARD_DEBUG) console.log('focus', b, 'clip', clip);
  await page.setViewport({ ...view, deviceScaleFactor: W / w });
  await place();
  await sleep(wait);
  // the crop was measured from the top of the window; the screenshot wants it from the top of the page
  const [sx, sy] = await page.evaluate(() => [scrollX, scrollY]);
  await page.screenshot({ path: out, clip: { ...clip, x: clip.x + sx, y: clip.y + sy }, captureBeyondViewport: false });
}
await browser.close();
console.log('wrote', out);
