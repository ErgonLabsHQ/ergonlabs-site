export type Fact = 'billed' | 'ordered' | 'received';
export type Mode = 'quick' | 'reasoning' | 'rule';

export const billed = 12;
export const ordered = 12;
export const cases = [
  { id: 'partial', name: '10 received', received: 10 },
  { id: 'complete', name: '12 received', received: 12 },
  { id: 'missing', name: 'Receipt missing', received: null },
] as const;

export const facts = [
  { id: 'billed', label: 'Billed', source: 'Invoice' },
  { id: 'ordered', label: 'Ordered', source: 'Purchase order' },
  { id: 'received', label: 'Received', source: 'Warehouse receipt' },
] as const;

export const modes: { id: Mode; label: string }[] = [
  { id: 'quick', label: 'Quick answer' },
  { id: 'reasoning', label: 'More reasoning' },
  { id: 'rule', label: 'App checks the rule' },
];

export type InvoiceCase = (typeof cases)[number];
type Tone = 'neutral' | 'miss' | 'match' | 'review';

export interface Beat {
  line: string;
  answer?: string;
  tone?: Tone;
  fact?: Fact;
}

export const prompt = 'Can this invoice go to approval?';

export function amount(fact: Fact, invoice: InvoiceCase) {
  return { billed, ordered, received: invoice.received }[fact];
}

export function trace(mode: Mode, invoice: InvoiceCase): Beat[] {
  const first = { fact: 'billed', line: `Read the invoice. It bills for ${billed} units.` } as const;
  if (mode === 'quick') return [
    first,
    { fact: 'ordered', line: `Compare ${billed} billed with ${ordered} ordered.` },
    {
      line: 'Matched the order. Skipped the receipt.',
      answer: 'Ready for approval',
      tone: invoice.received === billed ? 'neutral' : 'miss',
    },
  ];

  const { received } = invoice;
  const receipt: Beat = {
    fact: 'received',
    line: received === null ? 'Look for the receiving record. It is missing.' : `Read the receipt. It shows ${received} units arrived.`,
  };
  const result: Beat = received === null
    ? { line: 'Unknown how many arrived.', answer: 'Send to a person', tone: 'review' }
    : received < billed
      ? { line: `${billed} billed − ${received} received = ${billed - received} units short.`, answer: 'Hold the invoice', tone: 'match' }
      : { line: `${billed} billed = ${received} received.`, answer: 'Ready for approval', tone: 'match' };

  return mode === 'rule'
    ? [first, receipt, result]
    : [first, { fact: 'ordered', line: `The order shows ${ordered} units requested.` }, receipt, result];
}
