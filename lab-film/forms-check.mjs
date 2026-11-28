// Fills and submits every form on the site against a running dev server and prints what each one sent and
// showed. The network call is answered here (first "sent", then "failed"), so no email goes out.
//   node lab-film/forms-check.mjs [http://localhost:4321] [outDir]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const base = process.argv[2] ?? 'http://localhost:4321';
const out = process.argv[3];
if (out) mkdirSync(out, { recursive: true });
const chrome = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--hide-scrollbars'] });

const FORMS = [
  { path: '/#contact', sel: '[data-form]', fill: { name: 'Jane Doe', email: 'jane@company.com', message: 'Line one\nLine two' }, check: ['need'] },
  { path: '/audit', sel: '[data-mail-form]', fill: { name: 'Jane Doe', email: 'jane@company.com', url: 'https://example.com', details: 'Slow pages' } },
  { path: '/careers', sel: '[data-mail-form]', fill: { name: 'Jane Doe', email: 'jane@email.com', portfolio: 'https://github.com/jane' } },
  { path: '/intro', sel: '[data-intro]', steps: true },
];

for (const width of [1280, 390]) {
  for (const f of FORMS) {
    for (const ok of [true, false]) {
      const page = await browser.newPage();
      await page.setViewport({ width, height: 900, isMobile: width < 500, hasTouch: width < 500 });
      await page.setRequestInterception(true);
      let posted = null;
      page.on('request', (r) => {
        if (r.url().endsWith('/api/contact')) {
          posted = JSON.parse(r.postData());
          r.respond({ status: ok ? 200 : 502, contentType: 'application/json', body: JSON.stringify({ ok }) });
        } else r.continue();
      });
      await page.goto(base + f.path, { waitUntil: 'networkidle0' });
      await new Promise((r) => setTimeout(r, 1600)); // a person takes longer than a bot
      if (f.steps) {
        const type = async (n, v) => page.type(`${f.sel} [name="${n}"]`, v);
        const next = () => page.click(`${f.sel} [data-next]`);
        await type('name', 'Jane Doe'); await type('company', 'Acme'); await type('email', 'jane@company.com');
        await next();
        await page.click(`${f.sel} fieldset:not([hidden]) .opt`); await next();
        await page.click(`${f.sel} fieldset:not([hidden]) .opt`); await next();
        await page.click(`${f.sel} fieldset:not([hidden]) .opt`); await next();
        await type('details', 'A booking agent.\nBy March.');
        await next();
      } else {
        for (const [n, v] of Object.entries(f.fill)) await page.type(`${f.sel} [name="${n}"]`, v);
        for (const n of f.check ?? []) await page.$eval(`${f.sel} [name="${n}"]`, (el) => el.click());
        await page.$eval(`${f.sel} button[type=submit]`, (el) => el.click());
      }
      await page.waitForSelector(`${f.sel} .form-status:not([hidden])`);
      await new Promise((r) => setTimeout(r, 300));
      const seen = await page.$eval(f.sel, (form) => ({
        status: form.querySelector('.form-status').textContent,
        state: form.querySelector('.form-status').dataset.state,
        link: form.querySelector('.form-status a')?.href ?? null,
        disabled: form.querySelector('button[type=submit]').disabled,
        kept: form.querySelector('[name=name]').value,
        wide: document.documentElement.scrollWidth > innerWidth,
      }));
      console.log(width, f.path, ok ? 'OK ' : 'FAIL', JSON.stringify(seen));
      if (ok && width === 1280) console.log('   posted', JSON.stringify(posted));
      if (out) {
        await page.$eval(`${f.sel} .form-status`, (el) => el.scrollIntoView({ block: 'center' }));
        await page.screenshot({ path: join(out, `${f.path.replace(/\W+/g, '') || 'home'}-${width}-${ok ? 'sent' : 'failed'}.png`) });
      }
      await page.close();
    }
  }
}
await browser.close();
