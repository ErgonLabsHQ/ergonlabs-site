// Capture stills of a lab piece's film mode at chosen frame numbers. Used to check that a change did not move
// anything (compare two runs), and to make the index card images.
//
//   npm run dev                                   (in another terminal)
//   node lab-film/frames.mjs <slug> <out_dir> <frames> [wide|tall|card] [work_dir]
//
// <frames> is a comma list of 30 fps frame numbers, e.g. 0,90,600. With a work_dir the narration timeline
// (timings.json + the piece's film.json) is loaded first; without one the scene is only ticked.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { filmPath } from './pieces.mjs';

const [slug, outDir, list, format = 'wide', work] = process.argv.slice(2);
if (!slug || !outDir || !list) {
  console.error('usage: node lab-film/frames.mjs <slug> <out_dir> <frames> [wide|tall|card] [work_dir]');
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const want = list.split(',').map(Number).sort((a, b) => a - b);
const VIEW = {
  wide: { width: 1280, height: 720, deviceScaleFactor: 1.5 },
  tall: { width: 540, height: 960, deviceScaleFactor: 2 },
  card: { width: 1600, height: 1040, deviceScaleFactor: 1 },
};
const base = process.env.LAB_BASE ?? 'http://localhost:4321';
const chrome = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';

mkdirSync(outDir, { recursive: true });
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--hide-scrollbars', '--force-color-profile=srgb'] });
const page = await browser.newPage();
await page.setViewport(VIEW[format] ?? VIEW.wide);
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(`${base}/lab/${slug}?film`, { waitUntil: 'networkidle2', timeout: 60000 });
await page.evaluate(() => document.fonts.ready);
if (work) {
  const film = JSON.parse(readFileSync(filmPath(root, slug), 'utf8'));
  const timings = JSON.parse(readFileSync(join(work, 'timings.json'), 'utf8'));
  await page.evaluate((starts, lines) => window.__film.load(starts, lines), timings.starts, film.lines);
}
let f = 0;
for (const target of want) {
  for (; f < target; f++) await page.evaluate(() => window.__film.tick(2));
  const png = await page.screenshot({ type: 'png' });
  const file = join(outDir, `${slug}_${format}_${String(target).padStart(5, '0')}.png`);
  writeFileSync(file, png);
  console.log('wrote', file);
}
await browser.close();
