// The lookup behind "Why the AI quoted the wrong page": a small shop handbook, cut into slips of a few
// sentences, searched for the slips that best match a question. No drawing here. The page, the cabinet scene
// and the sandbox all call cut() and search(), so the results in the copy are the results on screen.
//
// Two searches are real, small versions of what products use:
//   words    the slips that share the question's words, rare words counting for more (BM25)
//   both     the two rankings merged by position (reciprocal rank fusion)
// The third is a stand-in. A real product turns text into a list of numbers with an embedding model and
// compares those. Here "meaning" is a hand-written table of which words are about the same thing. It behaves
// the same way for this handbook (cracked finds damaged) and the page says that it is a stand-in.

export type Mode = 'words' | 'meaning' | 'both';

export interface Settings {
  /** sentences per slip */
  size: number;
  /** slips handed to the model */
  k: number;
  mode: Mode;
  /** an out-of-date policy page is still in the folder */
  stale: boolean;
}
export const DEFAULTS: Settings = { size: 2, k: 2, mode: 'meaning', stale: false };

/** The handbook, one sentence per entry, in page order. */
export const HANDBOOK: string[] = [
  'Orders placed before 2pm are packed the same day.',
  'You can change an order until it has been packed.',
  'Standard delivery takes three to five working days.',
  'Express delivery arrives the next working day and costs six dollars.',
  'If a parcel is more than ten days late, we send a replacement free of charge.',
  'We deliver to every country in the European Union.',
  'Unused items can be returned within 60 days for store credit.',
  'Return postage is paid by the customer.',
  'Damaged items can be refunded within 30 days of delivery.',
  'Send us a photo first, because we cannot approve it without one.',
  'We accept cards, bank transfer and invoice for business accounts.',
  'Your card is charged when the order is packed, not when it is placed.',
  'Descale your kettle once a month with vinegar and water.',
  'If the display shows E4, the kettle has boiled dry and needs to cool.',
  'Every kettle carries a two year warranty against electrical faults.',
  'The warranty does not cover limescale or dropped appliances.',
  'Approved refunds reach your account within five working days.',
  'Refunds go back to the card you paid with.',
  'Gift cards never expire.',
  'They cannot be exchanged for cash.',
  'You can reset your password from the sign-in page.',
  'We never ask for your password by email.',
  'Support is open from 8am to 6pm on working days.',
  'Outside those hours, leave a message and we reply the next morning.',
];
/** A page from 2023 that nobody deleted. It is added after the handbook when `stale` is on. */
export const OLD_PAGE: string[] = [
  'Policy, 2023: cracked or damaged items get their money back within 14 days.',
  'Kettles that arrive damaged are covered too.',
];

export interface Chunk {
  id: number;
  /** sentence numbers, counting the old page after the handbook */
  sents: number[];
  text: string;
  stale: boolean;
}

export interface Question {
  id: string;
  /** a few words for a button */
  short: string;
  text: string;
  /** the sentences a right answer has to come from */
  needs: number[];
  right: string;
  /** what the model says with only some of those sentences */
  half?: string;
  /** what it says when the old page wins */
  old?: string;
}

export const QUESTIONS: Question[] = [
  {
    id: 'cracked',
    short: 'Cracked kettle',
    text: 'My kettle arrived cracked. Can I get my money back?',
    needs: [8, 9],
    right: 'Yes, within 30 days of delivery. Send us a photo of the damage first: we can\'t approve a refund without one.',
    half: 'Yes. Damaged items can be refunded within 30 days of delivery.',
    old: 'Yes. Cracked or damaged items get their money back within 14 days.',
  },
  { id: 'shipping', short: 'Shipping time', text: 'How long does standard shipping take?', needs: [2], right: 'Three to five working days.' },
  { id: 'e4', short: 'Error E4', text: 'What does E4 mean?', needs: [13], right: 'The kettle has boiled dry. Let it cool.' },
  { id: 'bank', short: 'Refund timing', text: 'When will the money reach my bank?', needs: [16], right: 'Within five working days of the refund being approved.' },
  { id: 'limescale', short: 'Limescale', text: 'Is limescale covered by the guarantee?', needs: [15], right: 'No. The warranty does not cover limescale.' },
  { id: 'login', short: 'Forgot login', text: "I forgot my login. What now?", needs: [20], right: 'Reset your password from the sign-in page.' },
  { id: 'spain', short: 'Post to Spain', text: 'Do you post to Spain?', needs: [5], right: 'Yes. We deliver to every country in the European Union.' },
  { id: 'late', short: 'Late parcel', text: "My parcel still hasn't come after two weeks.", needs: [4], right: "It's more than ten days late, so we'll send a replacement free of charge." },
];

// ---------------------------------------------------------------------------------------------------------
// Words

const STOP = new Set(
  'a an and are as at be been by can cannot do does for from get has have how i if in is it its me my not of on once one or our so still than that the their them they this to too us was we what when will with without you your now'.split(
    ' ',
  ),
);

/** Lower case, no punctuation, common words dropped, endings cut so "arrived" and "arrives" match. */
export function terms(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w && !STOP.has(w))
    .map((w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w.length > 3 ? w.replace(/s$/, '') : w))
    .map((w) => (w.length > 4 ? w.replace(/e$/, '') : w));
}

// Which words are about the same thing. The stand-in for an embedding model.
const ABOUT: Record<string, string[]> = {
  damage: ['damag', 'crack', 'broken', 'broke', 'smash', 'dent', 'dropp'],
  refund: ['refund', 'money', 'reimburs', 'repay'],
  delivery: ['deliver', 'delivery', 'ship', 'shipp', 'post', 'postag', 'arriv', 'parcel', 'express', 'come'],
  late: ['late', 'delay', 'week', 'wait', 'replacement'],
  kettle: ['kettl', 'applianc', 'descal', 'boil'],
  warranty: ['warranty', 'guarante', 'cover', 'limescal'],
  account: ['password', 'login', 'sign', 'forgot', 'reset', 'email'],
  abroad: ['country', 'europ', 'union', 'spain', 'franc', 'abroad'],
  pay: ['card', 'bank', 'transfer', 'invoic', 'charg', 'paid', 'pay', 'cash', 'account'],
  returns: ['return', 'unus', 'credit', 'exchang'],
  time: ['long', 'take', 'working', 'reach', 'when', 'hour', 'morn'],
};
const TOPIC = new Map<string, string[]>();
for (const [topic, words] of Object.entries(ABOUT)) for (const w of words) TOPIC.set(w, [...(TOPIC.get(w) ?? []), topic]);

/** The things a text is about. Each counts once, however often it comes up. */
function topics(text: string): Set<string> {
  const out = new Set<string>();
  for (const t of terms(text)) for (const topic of TOPIC.get(t) ?? []) out.add(topic);
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Cutting and searching

/** Cut the handbook into slips of `size` sentences, in page order, wherever that happens to fall. */
export function cut(o: Partial<Settings> = {}): Chunk[] {
  const set = { ...DEFAULTS, ...o };
  const out: Chunk[] = [];
  const pages: [string[], number, boolean][] = [[HANDBOOK, 0, false]];
  if (set.stale) pages.push([OLD_PAGE, HANDBOOK.length, true]);
  for (const [page, base, stale] of pages)
    for (let i = 0; i < page.length; i += set.size) {
      const part = page.slice(i, i + set.size);
      out.push({ id: out.length, sents: part.map((_, k) => base + i + k), text: part.join(' '), stale });
    }
  return out;
}

export type Outcome = 'right' | 'half' | 'old' | 'wrong' | 'none';

export interface Result {
  chunks: Chunk[];
  /** 0..1 per slip, 1 for the best match */
  scores: number[];
  /** slip ids, best first, only those that matched at all */
  order: number[];
  /** the slips handed to the model, best first */
  picked: number[];
  outcome: Outcome;
  answer: string;
}

function byWords(q: string, chunks: Chunk[]): number[] {
  const docs = chunks.map((c) => terms(c.text));
  const avg = docs.reduce((n, d) => n + d.length, 0) / docs.length;
  const want = [...new Set(terms(q))];
  return docs.map((d) => {
    let s = 0;
    for (const w of want) {
      const tf = d.filter((t) => t === w).length;
      if (!tf) continue;
      const df = docs.filter((x) => x.includes(w)).length;
      const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
      s += (idf * tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * (d.length / avg)));
    }
    return s;
  });
}

function byMeaning(q: string, chunks: Chunk[]): number[] {
  const a = topics(q);
  return chunks.map((c) => {
    const b = topics(c.text);
    let shared = 0;
    for (const k of a) if (b.has(k)) shared++;
    // the share of topics in common (cosine similarity of two yes/no lists)
    return shared ? shared / Math.sqrt(a.size * b.size) : 0;
  });
}

const rank = (scores: number[]) =>
  scores
    .map((s, i) => [s, i] as const)
    .filter(([s]) => s > 1e-9)
    .sort((x, y) => y[0] - x[0] || x[1] - y[1])
    .map(([, i]) => i);

/** Find the slips for a question and say what the model would answer from them. */
export function search(q: Question, o: Partial<Settings> = {}): Result {
  const set = { ...DEFAULTS, ...o };
  const chunks = cut(set);
  let raw: number[];
  if (set.mode === 'words') raw = byWords(q.text, chunks);
  else if (set.mode === 'meaning') raw = byMeaning(q.text, chunks);
  else {
    // merge the two rankings by position
    const lists = [rank(byWords(q.text, chunks)), rank(byMeaning(q.text, chunks))];
    raw = chunks.map((c) => lists.reduce((n, l) => n + (l.includes(c.id) ? 1 / (10 + l.indexOf(c.id)) : 0), 0));
  }
  const order = rank(raw);
  const max = Math.max(...raw, 1e-9);
  const scores = raw.map((s) => s / max);
  const picked = order.slice(0, set.k);
  const got = new Set(picked.flatMap((id) => chunks[id].sents));
  const have = q.needs.filter((s) => got.has(s));
  const oldAt = picked.findIndex((id) => chunks[id].stale);
  const needAt = picked.findIndex((id) => chunks[id].sents.includes(q.needs[0]));

  let outcome: Outcome;
  let answer: string;
  if (!picked.length) {
    outcome = 'none';
    answer = "I can't find that in the handbook.";
  } else if (q.old && oldAt >= 0 && (needAt < 0 || oldAt < needAt)) {
    outcome = 'old';
    answer = q.old;
  } else if (have.length === q.needs.length) {
    outcome = 'right';
    answer = q.right;
  } else if (have.length && q.half) {
    outcome = 'half';
    answer = q.half;
  } else {
    // the model answers from the best slip it was given, whatever it is about
    outcome = 'wrong';
    answer = HANDBOOK.concat(OLD_PAGE)[chunks[picked[0]].sents[0]];
  }
  return { chunks, scores, order, picked, outcome, answer };
}

/** Run every question and count the ones answered from the right passage. */
export function grade(o: Partial<Settings> = {}) {
  const rows = QUESTIONS.map((q) => search(q, o).outcome);
  return { rows, right: rows.filter((r) => r === 'right').length, of: rows.length };
}

export const OUTCOME_LABEL: Record<Outcome, string> = {
  right: 'From the right passage',
  half: 'Half the answer',
  old: 'From the old page',
  wrong: 'From the wrong page',
  none: 'Nothing found',
};
