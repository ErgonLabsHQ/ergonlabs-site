// The sums behind "What one AI answer costs": one support request split into the parts the model reads and
// the part it writes, priced per token. The page, the receipt drawing and the sandbox all call price(), so the
// numbers in the copy are the numbers on screen.
//
// The rates are examples, in dollars per million tokens. They are not any provider's price list, and the
// sandbox lets the visitor type their own.

export type Model = 'large' | 'small' | 'route';

export interface Rates {
  largeIn: number;
  largeOut: number;
  smallIn: number;
  smallOut: number;
}

export interface Settings {
  model: Model;
  /** bill the part that never changes at the cached rate */
  cache: boolean;
  /** resend only the last few turns of the chat */
  trim: boolean;
  /** share of requests that fail and are sent again, 0..1 */
  retry: number;
  perDay: number;
  /** share of requests solved without a person, 0..1 */
  solved: number;
  rates: Rates;
}

/** a cached read is billed at this share of the normal rate */
export const CACHED = 0.1;
/** with routing on, this share of requests goes to the small model */
export const EASY = 0.7;
/** tokens of chat kept when trimming is on */
export const KEEP = 600;
export const DAYS = 30;

export const DEFAULTS: Settings = {
  model: 'large',
  cache: false,
  trim: false,
  retry: 0,
  perDay: 5000,
  solved: 0.9,
  rates: { largeIn: 2, largeOut: 10, smallIn: 0.2, smallOut: 1 },
};

interface Part {
  key: string;
  /** on the page */
  label: string;
  /** on the receipt */
  short: string;
  tokens: number;
  /** identical on every request, so it can be cached */
  fixed?: boolean;
  /** written by the model, not read */
  out?: boolean;
}

/** One support request, in the order the app puts it together. */
export const PARTS: Part[] = [
  { key: 'instructions', label: 'Instructions', short: 'INSTRUCTIONS', tokens: 600, fixed: true },
  { key: 'tools', label: 'Tool definitions', short: 'TOOLS', tokens: 900, fixed: true },
  { key: 'history', label: 'Chat so far', short: 'CHAT SO FAR', tokens: 1800 },
  { key: 'documents', label: 'Help pages looked up', short: 'HELP PAGES', tokens: 2400 },
  { key: 'question', label: "Customer's question", short: 'QUESTION', tokens: 60 },
  { key: 'reply', label: 'The reply', short: 'REPLY', tokens: 280, out: true },
];

export type Tag = '' | 'CACHED' | 'TRIMMED';

export interface Line {
  key: string;
  label: string;
  short: string;
  tokens: number;
  /** dollars */
  cost: number;
  out: boolean;
  tag: Tag;
}

export interface Receipt {
  lines: Line[];
  /** dollars for one attempt */
  total: number;
  /** key of the costliest line */
  top: string;
  model: Model;
  read: number;
  written: number;
}

/** dollars per million tokens for this mix of models */
function rate(model: Model, out: boolean, r: Rates) {
  const large = out ? r.largeOut : r.largeIn;
  const small = out ? r.smallOut : r.smallIn;
  return model === 'large' ? large : model === 'small' ? small : EASY * small + (1 - EASY) * large;
}

/** The receipt for one attempt at one request. */
export function price(o: Partial<Settings> = {}): Receipt {
  const set = { ...DEFAULTS, ...o };
  const lines: Line[] = PARTS.map((p) => {
    const trimmed = set.trim && p.key === 'history';
    const cached = set.cache && !!p.fixed;
    const tokens = trimmed ? KEEP : p.tokens;
    const cost = (tokens * rate(set.model, !!p.out, set.rates) * (cached ? CACHED : 1)) / 1e6;
    return { key: p.key, label: p.label, short: p.short, tokens, cost, out: !!p.out, tag: cached ? 'CACHED' : trimmed ? 'TRIMMED' : '' };
  });
  const total = lines.reduce((n, l) => n + l.cost, 0);
  const top = lines.reduce((a, b) => (b.cost > a.cost ? b : a)).key;
  const sum = (out: boolean) => lines.filter((l) => l.out === out).reduce((n, l) => n + l.tokens, 0);
  return { lines, total, top, model: set.model, read: sum(false), written: sum(true) };
}

/** What one request costs on average once failed attempts are paid for too. */
export function perRequest(o: Partial<Settings> = {}) {
  const set = { ...DEFAULTS, ...o };
  return price(set).total * (1 + set.retry);
}
export function perMonth(o: Partial<Settings> = {}) {
  const set = { ...DEFAULTS, ...o };
  return perRequest(set) * set.perDay * DAYS;
}
/** The bill divided by the requests that needed no person. */
export function perSolved(o: Partial<Settings> = {}) {
  const set = { ...DEFAULTS, ...o };
  return perRequest(set) / Math.max(0.01, set.solved);
}

/** 0.02178 -> "2.18" */
export const cents = (dollars: number, digits = 2) => (dollars * 100).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const dollars = (n: number) => Math.round(n).toLocaleString('en-US');

export const MODEL_LINE: Record<Model, string> = {
  large: 'LARGE MODEL',
  small: 'SMALL MODEL',
  route: `${Math.round(EASY * 100)}% SMALL · ${Math.round((1 - EASY) * 100)}% LARGE`,
};
