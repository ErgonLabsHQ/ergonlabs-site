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

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The enquiry as a branded email: the site's dark band with the owl, the answers as a table, long answers as
// their own block, and a reply button. Tables and inline styles only, because mail apps ignore most CSS.
function page(label, form, name, email, rows) {
  const font = "font-family:Geist,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
  const value = (v) => (/^https?:\/\/\S+$/.test(v) ? `<a href="${esc(v)}" style="color:#232323">${esc(v)}</a>` : esc(v));
  // the name is the heading, so it is not repeated in the table
  const short = rows.filter(([k, v]) => k !== 'Name' && !v.includes('\n') && v.length <= 90);
  const long = rows.filter(([, v]) => v.includes('\n') || v.length > 90);
  const line = (k, v) =>
    `<tr><td style="padding:10px 16px 10px 0;border-bottom:1px solid #e4e4e4;${font};font-size:12px;line-height:20px;letter-spacing:.06em;text-transform:uppercase;color:#707070;white-space:nowrap;vertical-align:top">${esc(k)}</td>` +
    `<td style="padding:10px 0;border-bottom:1px solid #e4e4e4;${font};font-size:15px;line-height:22px;color:#232323;word-break:break-word">${value(v)}</td></tr>`;
  const block = (k, v) =>
    `<p style="margin:24px 0 8px;${font};font-size:12px;line-height:20px;letter-spacing:.06em;text-transform:uppercase;color:#707070">${esc(k)}</p>` +
    `<div style="padding:16px 18px;background:#efefef;border-left:3px solid #f5a524;${font};font-size:15px;line-height:24px;color:#232323;white-space:pre-wrap;word-break:break-word">${esc(v)}</div>`;
  const first = esc(name.split(' ')[0]);
  return `<!doctype html><html><body style="margin:0;padding:0;background:#efefef">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efefef"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff">
<tr><td style="background:#232323;padding:18px 28px">
  <table role="presentation" cellpadding="0" cellspacing="0"><tr>
    <td style="padding-right:12px"><img src="https://www.ergonlabs.studio/owl-logo.png" width="32" height="32" alt="" style="display:block;border:0"></td>
    <td style="${font};font-size:17px;font-weight:700;letter-spacing:-.02em;color:#efefef">Ergon Labs</td>
  </tr></table>
</td></tr>
<tr><td style="padding:30px 28px 8px">
  <p style="margin:0 0 6px;${font};font-size:12px;line-height:20px;letter-spacing:.08em;text-transform:uppercase;color:#b87503">${esc(label)}</p>
  <h1 style="margin:0;${font};font-size:26px;line-height:32px;font-weight:700;letter-spacing:-.03em;color:#232323">${esc(name)}</h1>
</td></tr>
<tr><td style="padding:12px 28px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${short.map(([k, v]) => line(k, v)).join('')}</table>
  ${long.map(([k, v]) => block(k, v)).join('')}
</td></tr>
<tr><td style="padding:28px">
  <a href="mailto:${esc(email)}?subject=${encodeURIComponent(`Re: your message to Ergon Labs`)}" style="display:inline-block;background:#232323;color:#ffffff;text-decoration:none;padding:13px 22px;${font};font-size:15px;font-weight:600">Reply to ${first} &rarr;</a>
  <p style="margin:14px 0 0;${font};font-size:13px;line-height:20px;color:#707070">Or just hit reply. It goes to ${esc(email)}.</p>
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e4e4e4;${font};font-size:12px;line-height:18px;color:#8a8a8a">Sent from the ${esc(form)} form on ergonlabs.studio</td></tr>
</table></td></tr></table></body></html>`;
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

  const clean = rows.map((r) => [oneLine(r?.[0], 80), String(r?.[1] ?? '').trim().slice(0, 6000)]).filter(([k, v]) => k && v);
  if (!clean.length) return json(400, { ok: false, error: 'invalid' });
  const body = clean.map(([k, v]) => (v.includes('\n') ? `${k}:\n${v}` : `${k}: ${v}`)).join('\n\n');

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
      html: page(label, data.form, name, email, clean),
    }),
  }).catch(() => null);

  if (!sent?.ok) {
    console.error('contact: Resend refused the email', sent?.status, await sent?.text().catch(() => ''));
    return json(502, { ok: false, error: 'send_failed' });
  }
  return json(200, { ok: true });
}

/** the email as HTML, exported so it can be previewed without sending */
export const preview = page;

export function GET() {
  return json(405, { ok: false, error: 'post_only' });
}
