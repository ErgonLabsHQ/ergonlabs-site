// Sends a form to /api/contact (api/contact.js), which emails it to us. Used by every form on the site.
// The form shows what happened in a status line under itself: sending, sent, or our address if it failed,
// so an enquiry is never lost silently.

export type Row = [label: string, value: string];
type Kind = 'contact' | 'intro' | 'audit' | 'careers';

const SENT: Record<Kind, string> = {
  contact: 'Sent. An engineer will reply within one working day.',
  intro: 'Sent. An engineer will reply within one working day.',
  audit: "Sent. We'll email you the video when the audit is done.",
  careers: "Sent. We'll reach out if it's a fit.",
};

/** every filled text field of a form, under its visible label */
export function rowsOf(form: HTMLFormElement): Row[] {
  const d = new FormData(form);
  return [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[name]:not([data-trap]), textarea[name]')]
    .map((el): Row => [el.closest('label')?.querySelector('span')?.textContent ?? el.name, String(d.get(el.name) ?? '').trim()])
    .filter(([, v]) => v);
}

/** Prepare a form once: adds the hidden field bots fill in, and the status line. Returns the send function. */
export function wire(form: HTMLFormElement, kind: Kind) {
  const loaded = Date.now();
  const address = form.dataset.email ?? '';

  // people never see or reach this field; a bot that fills every input gives itself away
  const trap = document.createElement('input');
  trap.name = 'site';
  trap.tabIndex = -1;
  trap.autocomplete = 'off';
  trap.dataset.trap = '';
  trap.setAttribute('aria-hidden', 'true');
  trap.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;opacity:0';
  form.append(trap);

  const status = document.createElement('p');
  status.className = 'form-status';
  status.setAttribute('role', 'status');
  status.hidden = true;
  form.append(status);

  const say = (state: 'busy' | 'ok' | 'fail', text: string, link = false) => {
    status.hidden = false;
    status.dataset.state = state;
    status.textContent = text;
    if (link && address) {
      const a = document.createElement('a');
      a.href = `mailto:${address}`;
      a.textContent = address;
      status.append(' ', a);
    }
  };

  let busy = false;
  return async (rows: Row[]) => {
    if (busy) return false;
    busy = true;
    const d = new FormData(form);
    const button = form.querySelector<HTMLButtonElement>('button[type=submit]');
    if (button) button.disabled = true;
    say('busy', 'Sending…');
    let ok = false;
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          form: kind,
          name: String(d.get('name') ?? ''),
          email: String(d.get('email') ?? ''),
          rows,
          site: trap.value,
          took: Date.now() - loaded,
        }),
      });
      ok = res.ok && (await res.json()).ok === true;
    } catch {
      ok = false;
    }
    busy = false;
    if (ok) {
      form.reset();
      form.classList.add('is-sent');
      say('ok', SENT[kind]);
    } else {
      if (button) button.disabled = false;
      say('fail', "That didn't send. Please email us at", true);
    }
    return ok;
  };
}
