// Screenshot a lab piece the way a visitor reaches it: every scroll step ([data-step]) or, for a piece that
// is scrubbed by the scroll, every position listed in its data-scrub attribute. A piece with neither is shot
// one screen at a time. Then the sandbox. For reviewing a piece before it goes live.
//
//   npm run dev                                   (in another terminal)
//   node lab-film/shots.mjs <slug> <out_dir> [desktop|phone] [wait_ms]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const [slug, outDir, format = 'desktop', wait = '5000'] = process.argv.slice(2);
if (!slug || !outDir) {
  console.error('usage: node lab-film/shots.mjs <slug> <out_dir> [desktop|phone] [wait_ms]');
  process.exit(1);
}
const view = format === 'phone' ? { width: 390, height: 800, deviceScaleFactor: 2, isMobile: true } : { width: 1440, height: 860, deviceScaleFactor: 1 };
const base = process.env.LAB_BASE ?? 'http://localhost:4321';
const chrome = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(outDir, { recursive: true });
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--hide-scrollbars', '--force-color-profile=srgb'] });
const page = await browser.newPage();
await page.setViewport(view);
page.on('pageerror', (e) => console.error('page error:', e.message));
page.on('console', (m) => m.type() === 'error' && console.error('console error:', m.text()));
await page.goto(`${base}/lab/${slug}`, { waitUntil: 'networkidle2', timeout: 60000 });
await page.evaluate(() => document.fonts.ready);
// a piece scrubbed by the scroll lists the positions worth a look in data-scrub (progress through the section)
const scrub = await page.evaluate(() => document.querySelector('[data-scrub]')?.dataset.scrub ?? '');
if (scrub) {
  const stops = scrub.split(',').map(Number);
  // a piece with an entrance says how long to wait before the first shot (data-scrub-wait, in ms)
  await sleep(await page.evaluate(() => +(document.querySelector('[data-scrub]').dataset.scrubWait ?? 0)));
  for (let i = 0; i < stops.length; i++) {
    await page.evaluate((p) => {
      const el = document.querySelector('[data-scrub]');
      const r = el.getBoundingClientRect();
      scrollTo(0, scrollY + r.top + p * (r.height - innerHeight));
    }, stops[i]);
    await sleep(900);
    const file = join(outDir, `${slug}_${format}_step${i}.png`);
    await page.screenshot({ path: file });
    console.log('wrote', file);
  }
}
const n = await page.evaluate(() => document.querySelectorAll('[data-step]').length);
for (let i = 0; i < n; i++) {
  await page.evaluate((k) => {
    const el = document.querySelectorAll('[data-step]')[k];
    const r = el.getBoundingClientRect();
    scrollTo(0, scrollY + r.top + r.height / 2 - innerHeight / 2);
  }, i);
  await sleep(i === 0 ? 800 : +wait);
  const file = join(outDir, `${slug}_${format}_step${i}.png`);
  await page.screenshot({ path: file });
  console.log('wrote', file);
}
// a piece with neither (a gallery) is shot one screen at a time, down to its last section
if (!scrub && !n) {
  const stops = await page.evaluate(() => {
    const end = (document.querySelector('.closing')?.getBoundingClientRect().top ?? document.body.scrollHeight) + scrollY;
    const out = [];
    for (let y = 0; y < end - innerHeight * 0.3 && out.length < 14; y += innerHeight * 0.86) out.push(Math.round(y));
    return out;
  });
  for (let i = 0; i < stops.length; i++) {
    await page.evaluate((y) => scrollTo(0, y), stops[i]);
    await sleep(1250);
    const file = join(outDir, `${slug}_${format}_step${i}.png`);
    await page.screenshot({ path: file });
    console.log('wrote', file);
  }
}
const box = await page.$('[data-sandbox]');
if (box) {
  await page.evaluate(() => document.querySelector('[data-sandbox]').scrollIntoView());
  await sleep(1200);
  const file = join(outDir, `${slug}_${format}_sandbox.png`);
  await page.screenshot({ path: file });
  console.log('wrote', file);
}
await browser.close();
