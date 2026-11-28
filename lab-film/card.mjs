// Make the 1600x1040 index card image for a lab piece that is scrubbed by the scroll: open the page, hide the
// nav, scroll its [data-scrub] section to a chosen position and take the picture.
//
//   node lab-film/card.mjs <slug> <progress 0..1> [out.png] [wait_ms]
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const [slug, at = '0.5', outArg, wait = '1200'] = process.argv.slice(2);
if (!slug) {
  console.error('usage: node lab-film/card.mjs <slug> <progress> [out.png] [wait_ms]');
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = outArg ?? join(root, 'public/lab', `${slug}.png`);
const base = process.env.LAB_BASE ?? 'http://localhost:4321';
const chrome = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--hide-scrollbars', '--force-color-profile=srgb'] });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1040, deviceScaleFactor: 1 });
await page.goto(`${base}/lab/${slug}`, { waitUntil: 'networkidle2', timeout: 60000 });
await page.evaluate(() => document.fonts.ready);
await page.addStyleTag({ content: '.nav, .cursor { visibility: hidden !important; }' });
await page.evaluate((p) => {
  const el = document.querySelector('[data-scrub]') ?? document.body;
  const r = el.getBoundingClientRect();
  scrollTo(0, scrollY + r.top + p * (r.height - innerHeight));
}, +at);
await new Promise((r) => setTimeout(r, +wait));
await page.screenshot({ path: out });
await browser.close();
console.log('wrote', out);
