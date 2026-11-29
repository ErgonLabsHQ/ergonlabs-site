type Decision = 'ready' | 'hold' | 'review';

export const labels: Record<Decision, string> = {
  ready: 'Ready for approval',
  hold: 'Hold the invoice',
  review: 'Send to a person',
};

export const billed = 12;

interface InvoiceCase {
  id: string;
  name: string;
  received: number | null;
  drafts: readonly [Decision, Decision, Decision];
}

// Fixed drafts let the reader change the evidence without depending on a model call.
export const cases = [
  { id: 'partial', name: 'Partial delivery', received: 10, drafts: ['ready', 'ready', 'hold'] },
  { id: 'complete', name: 'Full delivery', received: 12, drafts: ['ready', 'ready', 'ready'] },
  { id: 'missing', name: 'Missing receipt', received: null, drafts: ['ready', 'hold', 'hold'] },
] as const satisfies readonly InvoiceCase[];

export function recordSummary(received: InvoiceCase['received']) {
  return received === null ? 'Warehouse record unavailable' : `Warehouse record shows ${received} units received`;
}

export function compare({ received, drafts }: InvoiceCase) {
  const [first, second, third] = drafts;
  const vote = first === second || first === third ? first : second === third ? second : 'review';
  const checked: Decision = received === null ? 'review' : received < billed ? 'hold' : 'ready';
  const evidence = received === null
    ? 'The receiving record is missing. A person has to find it before the invoice can move on.'
    : received < billed
      ? `The receiving record accounts for ${received} of the ${billed} billed units. The invoice stays on hold.`
      : `The receiving record accounts for all ${billed} billed units. The invoice can go to approval.`;

  return [
    {
      name: 'One answer', work: '1 draft', result: labels[first],
      detail: first === checked ? 'The first draft agrees with the rule in this case.' : 'The first draft skips an exception in the receiving record.',
      verdict: first === checked ? 'Matches the rule' : 'Misses the rule',
    },
    {
      name: 'Three answers, one vote', work: '3 drafts', result: labels[vote],
      detail: `The drafts vote ${drafts.join(', ')}. A tie would go to a person.`,
      verdict: vote === checked ? 'Matches the rule' : 'Misses the rule',
    },
    {
      name: 'One answer with a check', work: '1 draft · 1 records check', result: labels[checked],
      detail: evidence, verdict: 'Rule applied',
    },
  ];
}
