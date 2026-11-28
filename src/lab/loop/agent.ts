// The model behind "An AI agent is a loop". No drawing here: this file is the loop itself, the way the app
// around a model runs it. One customer asks Ergon Trips for a refund; the app sends the conversation to the
// model, the model writes either a tool call or an answer, the app runs the tool and adds the result, and it
// all goes round again.
//
// No language model runs on the page. decide() stands in for one: it reads the conversation so far and picks
// the next move by fixed rules. Everything else (running tools, the step cap, the approval gate) is ordinary
// app code, exactly as it would be around a real model.

import { tokenize } from '../desk/convo';

export type ToolName = 'find_booking' | 'refund_policy' | 'issue_refund';
export const TOOLS: ToolName[] = ['find_booking', 'refund_policy', 'issue_refund'];
export const TOOL_LABEL: Record<ToolName, string> = { find_booking: 'Bookings', refund_policy: 'Policy', issue_refund: 'Refunds' };

/** system = the app's instructions, user = the customer, call / answer = written by the model,
    result / error = what a tool gave back, note = the app stepping in */
export type Kind = 'system' | 'user' | 'call' | 'result' | 'error' | 'answer' | 'note';

export interface Entry {
  id: string;
  kind: Kind;
  text: string;
  toks: string[];
  tool?: ToolName;
  /** the model call that wrote this (0 for what was there before the first one) */
  lap: number;
}

export interface Settings {
  /** the most model calls the app allows for one request */
  cap: number;
  /** stop before issue_refund and wait for a person */
  approve: boolean;
  broken: ToolName | null;
  /** a broken tool fails once and then works; otherwise it stays down */
  once: boolean;
}
export const DEFAULTS: Settings = { cap: 6, approve: false, broken: null, once: true };

/** What one advance() did, so the scene can show it. */
export type Event =
  | { type: 'ask'; entry: Entry }
  | { type: 'write'; entry: Entry }
  | { type: 'gate'; tool: ToolName }
  | { type: 'run'; tool: ToolName; ok: boolean }
  | { type: 'result'; entry: Entry }
  | { type: 'cap'; entry: Entry }
  | { type: 'none' };

export type State = 'empty' | 'idle' | 'called' | 'gate' | 'ran' | 'done';

const BOOKING = 'ET-4821';
const PAID = '412.00';
const RESULTS: Record<ToolName, string> = {
  find_booking: `{"trip":"Lisbon","paid":${PAID},"status":"cancelled by airline"}`,
  refund_policy: '{"refund":"full","days":7}',
  issue_refund: '{"ok":true,"ref":"RF-9037"}',
};
const ARGS: Record<ToolName, string> = {
  find_booking: `{"id":"${BOOKING}"}`,
  refund_policy: '{"reason":"cancelled by airline"}',
  issue_refund: `{"id":"${BOOKING}","amount":${PAID}}`,
};
const TIMEOUT = '{"error":"timed out after 10 s"}';
const DECLINED = '{"error":"declined by a person"}';

const ANSWER = {
  ok: `Done. €${PAID} is going back to your card. The reference is RF-9037 and it can take up to 7 days.`,
  find_booking: `I can't reach our booking system right now, so I can't look up ${BOOKING}. I've passed this to a colleague.`,
  refund_policy: "I found your booking but I can't check the refund rules right now. I've passed this to a colleague.",
  issue_refund: `You're owed €${PAID} in full, but the payment didn't go through on my side. A colleague will finish it today.`,
  declined: `You're owed €${PAID} under our cancellation rules. A colleague has to sign this one off and will email you.`,
};

export class Run {
  set: Settings;
  entries: Entry[] = [];
  state: State = 'empty';
  /** model calls so far */
  laps = 0;
  /** tokens the model has read across all its calls */
  read = 0;
  /** tokens sent on the latest call */
  lastRead = 0;
  /** how the request ended */
  end: 'answer' | 'cap' | null = null;
  private pending: { tool: ToolName; ok: boolean; text: string } | null = null;
  private failed = new Set<ToolName>();
  private n = 0;

  constructor(set: Partial<Settings> = {}) {
    this.set = { ...DEFAULTS, ...set };
    this.add('system', 'You handle refunds for Ergon Trips. Tools: find_booking, refund_policy, issue_refund.');
  }

  private add(kind: Kind, text: string, tool?: ToolName): Entry {
    const e: Entry = { id: `e${this.n++}`, kind, text, toks: tokenize(text), tool, lap: this.laps };
    this.entries.push(e);
    return e;
  }

  /** tokens in the conversation right now: what the next model call would be sent */
  size() {
    return this.entries.reduce((n, e) => n + (e.kind === 'note' ? 0 : e.toks.length), 0);
  }
  last() {
    return this.entries[this.entries.length - 1];
  }
  /** the tool the loop is working with right now, if any */
  tool(): ToolName | null {
    if (this.state === 'called' || this.state === 'gate') return this.last().tool ?? null;
    if (this.state === 'ran') return this.pending?.tool ?? null;
    return null;
  }
  ranOk() {
    return this.pending?.ok ?? false;
  }

  /** The stand-in for the model: read everything so far, write the next move. */
  private decide(): { tool: ToolName } | { answer: string } {
    const errs = (t: ToolName) => this.entries.filter((e) => e.kind === 'error' && e.tool === t).length;
    const got = (t: ToolName) => this.entries.some((e) => e.kind === 'result' && e.tool === t);
    if (this.entries.some((e) => e.kind === 'error' && e.text === DECLINED)) return { answer: ANSWER.declined };
    for (const t of TOOLS) {
      if (got(t)) continue;
      // a failed tool is tried once more, then the model says so instead of guessing
      if (errs(t) >= 2) return { answer: ANSWER[t] };
      return { tool: t };
    }
    return { answer: ANSWER.ok };
  }

  /** Move the loop on by one stage. */
  advance(): Event {
    switch (this.state) {
      case 'empty': {
        this.state = 'idle';
        return { type: 'ask', entry: this.add('user', `My flight to Lisbon was cancelled. Booking ${BOOKING}. Can I get my money back?`) };
      }
      case 'idle': {
        if (this.laps >= this.set.cap) {
          this.state = 'done';
          this.end = 'cap';
          return { type: 'cap', entry: this.add('note', `Stopped by the app after ${this.set.cap} model calls. Passed to a person.`) };
        }
        // one model call: everything so far is sent and read
        this.lastRead = this.size();
        this.read += this.lastRead;
        this.laps++;
        const move = this.decide();
        if ('answer' in move) {
          this.state = 'done';
          this.end = 'answer';
          return { type: 'write', entry: this.add('answer', move.answer) };
        }
        this.state = 'called';
        return { type: 'write', entry: this.add('call', `${move.tool}(${ARGS[move.tool]})`, move.tool) };
      }
      case 'called': {
        const tool = this.last().tool!;
        if (tool === 'issue_refund' && this.set.approve) {
          this.state = 'gate';
          return { type: 'gate', tool };
        }
        return this.exec(tool);
      }
      case 'gate':
        // waiting for approve(); the story approves by itself
        return this.approve(true);
      case 'ran': {
        const p = this.pending!;
        this.pending = null;
        this.state = 'idle';
        return { type: 'result', entry: this.add(p.ok ? 'result' : 'error', p.text, p.tool) };
      }
      default:
        return { type: 'none' };
    }
  }

  /** The app runs the real function. A broken tool times out. */
  private exec(tool: ToolName): Event {
    const down = this.set.broken === tool && !(this.set.once && this.failed.has(tool));
    if (down) this.failed.add(tool);
    this.pending = { tool, ok: !down, text: down ? TIMEOUT : RESULTS[tool] };
    this.state = 'ran';
    return { type: 'run', tool, ok: !down };
  }

  /** A person answers the approval gate. */
  approve(yes: boolean): Event {
    if (this.state !== 'gate') return { type: 'none' };
    const tool = this.last().tool!;
    if (yes) return this.exec(tool);
    this.pending = { tool, ok: false, text: DECLINED };
    this.state = 'ran';
    return { type: 'run', tool, ok: false };
  }
}

/** The loop after `n` advances, built at once. */
export function build(set: Partial<Settings>, n: number) {
  const r = new Run(set);
  for (let i = 0; i < n && r.state !== 'done'; i++) r.advance();
  return r;
}

export const KIND_LABEL: Record<Kind, string> = {
  system: 'Instructions',
  user: 'Customer',
  call: 'Model · tool call',
  result: 'Tool result',
  error: 'Tool error',
  answer: 'Model · answer',
  note: 'App',
};
