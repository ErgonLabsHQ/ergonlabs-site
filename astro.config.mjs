import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { loadEnv } from 'vite';

// On Vercel, api/contact.js runs as a function. This mounts the same handler in `npm run dev`, so the forms
// can be tried locally (RESEND_API_KEY from .env; without it the form shows its "didn't send" line).
const devApi = {
  name: 'dev-api',
  configureServer(server) {
    Object.assign(process.env, loadEnv('development', process.cwd(), ''));
    server.middlewares.use('/api/contact', async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const { POST, GET } = await server.ssrLoadModule('/api/contact.js');
      const request = new Request(`http://${req.headers.host}${req.originalUrl}`, {
        method: req.method,
        headers: req.headers,
        body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
      });
      const out = await (req.method === 'POST' ? POST : GET)(request);
      res.statusCode = out.status;
      out.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(await out.text());
    });
  },
};

export default defineConfig({
  // The live domain, used for canonical URLs, Open Graph URLs and the sitemap.
  site: 'https://www.ergonlabs.studio',
  integrations: [
    // the archived design variations stay reachable but are kept out of the sitemap (they are noindex too)
    sitemap({
      filter: (page) => !page.includes('/archive') && !page.includes('/404'),
      // match the canonical URLs, which have no trailing slash
      serialize: (item) => ({ ...item, url: item.url.replace(/(.)\/$/, '$1') }),
    }),
  ],
  vite: { plugins: [devApi] },
  // hide Astro's floating dev toolbar during `npm run dev`
  devToolbar: { enabled: false },
});
