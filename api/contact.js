// The one server function on the site: every form posts here and it emails the enquiry to us through Resend.
// Vercel runs any file in /api as a function, so the rest of the site stays static.
// In `npm run dev` the same handler is mounted by the small plugin in astro.config.mjs.
//
// Environment variables (Vercel > Project > Settings > Environment Variables, or .env locally):
//   RESEND_API_KEY  required. Without it the function answers 503 and the form shows our address instead.
//   CONTACT_TO      optional. The inbox that receives enquiries. Defaults to the address below.
//   CONTACT_FROM    optional. Defaults to Resend's shared sender, which only delivers to the inbox the Resend
//                   account was opened with. Once ergonlabs.studio is verified in Resend, set this to
//                   something like "Ergon Labs site <forms@ergonlabs.studio>".

const TO = 'ergonlabs.hq@gmail.com';
const FROM = 'Ergon Labs site <onboarding@resend.dev>';

// the subject line for each form; anything else is refused
const KINDS = {
  contact: 'Project enquiry',
  intro: 'Project enquiry',
  audit: 'Free audit request',
  careers: 'Application',
};

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const oneLine = (v, max) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);

// only our own pages may post here (the live site, Vercel previews and local dev)
function ownPage(request) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    const host = new URL(origin).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === 'ergonlabs.studio' || host.endsWith('.ergonlabs.studio') || host.endsWith('.vercel.app');
  } catch {
    return false;
  }
}

export async function POST(request) {
  if (!ownPage(request)) return json(403, { ok: false, error: 'forbidden' });

  let data;
  try {
    const raw = await request.text();
    if (raw.length > 20000) return json(413, { ok: false, error: 'too_long' });
    data = JSON.parse(raw);
  } catch {
    return json(400, { ok: false, error: 'bad_request' });
  }

  const label = KINDS[data?.form];
  const name = oneLine(data?.name, 120);
  const email = oneLine(data?.email, 200);
  const rows = Array.isArray(data?.rows) ? data.rows.slice(0, 20) : [];
  if (!label || !name || !/^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(email) || !rows.length) {
    return json(400, { ok: false, error: 'invalid' });
  }

  // Bots fill the hidden field or submit the moment the page loads. Tell them it worked and send nothing.
  if (data.site || !(Number(data.took) >= 1500)) return json(200, { ok: true });

  const body = rows
    .map((r) => [oneLine(r?.[0], 80), String(r?.[1] ?? '').trim().slice(0, 6000)])
    .filter(([k, v]) => k && v)
    .map(([k, v]) => (v.includes('\n') ? `${k}:\n${v}` : `${k}: ${v}`))
    .join('\n\n');

  const key = process.env.RESEND_API_KEY;
  if (!key) return json(503, { ok: false, error: 'not_configured' });

  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: process.env.CONTACT_FROM || FROM,
      to: [process.env.CONTACT_TO || TO],
      reply_to: email,
      subject: `${label} from ${name}`,
      text: `${body}\n\n--\nSent from the ${data.form} form on ergonlabs.studio. Reply to this email to answer ${name}.`,
    }),
  }).catch(() => null);

  if (!sent?.ok) {
    console.error('contact: Resend refused the email', sent?.status, await sent?.text().catch(() => ''));
    return json(502, { ok: false, error: 'send_failed' });
  }
  return json(200, { ok: true });
}

export function GET() {
  return json(405, { ok: false, error: 'post_only' });
}
