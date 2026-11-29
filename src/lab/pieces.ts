// Every Lab piece. Newest first. Add a piece here and it appears on the index, unless it sets
// `listed: false`: the design guides do, because the design page (/lab/arrival) is their way in and lists
// them itself.
export interface Piece {
  href: string;
  title: string;
  blurb: string;
  date: string; // ISO
  topic: string;
  kind: 'Interactive' | 'Article' | 'Study';
  minutes: number;
  image: string;
  alt: string;
  /** false keeps the piece off the /lab index (it is still built, linked from elsewhere and in the sitemap) */
  listed?: boolean;
}

export const pieces: Piece[] = [
  {
    href: '/lab/rag',
    title: 'Why the AI quoted the wrong page',
    blurb: 'How RAG works, shown on one customer question. A handbook is cut into slips and filed in drawers, then a bad search, a bad cut and an old page each hand the model the wrong thing.',
    date: '2026-11-30',
    topic: 'AI',
    kind: 'Interactive',
    minutes: 4,
    image: '/lab/rag.png',
    alt: 'An isometric cabinet of small drawers, some pulled out, one with an amber card, an owl on top and paper slips flying to a stand beside it',
  },
  {
    href: '/lab/cost',
    title: 'What one AI answer costs',
    blurb: 'One support answer printed as a receipt: what the model reads, what it writes and what a month of them comes to. Then switch on the savings, with your own rates.',
    date: '2026-11-30',
    topic: 'AI',
    kind: 'Interactive',
    minutes: 4,
    image: '/lab/cost.png',
    alt: 'An isometric till printing a long paper receipt with one amber line, an owl sitting on the till and a stack of receipts on a spike beside it',
  },
  {
    href: '/lab/reasoning',
    title: 'Should AI approve this invoice?',
    blurb: 'Your supplier billed for 12 units. Your warehouse logged 10. See how an AI assistant handles the mismatch and how we’d test the workflow with your team.',
    date: '2026-11-29',
    topic: 'AI',
    kind: 'Interactive',
    minutes: 4,
    image: '/lab/reasoning.png',
    alt: 'An isometric owl beside three invoice records and an amber decision tile showing that two units are short',
  },
  {
    href: '/lab/arrival',
    title: 'Design, taken apart',
    blurb: 'Short guides to how good interfaces get made: a screen you fix yourself, and motion you can drag through with your pointer.',
    date: '2026-11-29',
    topic: 'Design',
    kind: 'Interactive',
    minutes: 3,
    image: '/lab/arrival.png',
    alt: 'A black hole with an amber ring and white streaks rushing past it',
  },
  {
    href: '/lab/motion',
    listed: false,
    title: 'Why motion feels good',
    blurb: 'Seven live exhibits on easing, duration, springs, stagger and overshoot, each with its curve drawn beside it. Drag time with your pointer, then shape a curve of your own.',
    date: '2026-11-29',
    topic: 'Design',
    kind: 'Interactive',
    minutes: 4,
    image: '/lab/motion.png',
    alt: 'A curve on graph paper beside two rows of squares, one evenly spaced and one bunching up as it arrives',
  },
  {
    href: '/lab/ugly-to-polished',
    listed: false,
    title: 'Same screen, eight fixes',
    blurb: 'A messy booking screen that you fix yourself, one design rule at a time. Every mark on it is measured from the screen, and at the end you time yourself on both versions.',
    date: '2026-11-29',
    topic: 'Design',
    kind: 'Interactive',
    minutes: 4,
    image: '/lab/ugly-to-polished.png',
    alt: 'A travel booking screen on dotted paper with pink measuring marks between its parts',
  },
  {
    href: '/lab/agent-loop',
    title: 'An AI agent is a loop',
    blurb: 'Follow one refund request round the loop: the model asks for a tool, the app runs it, the result goes back in. Then break a tool and see what happens.',
    date: '2026-11-29',
    topic: 'AI',
    kind: 'Interactive',
    minutes: 4,
    image: '/lab/agent-loop.png',
    alt: 'An isometric tray of small tiles with an owl on its corner and three wireframe machines in front of it, one group of tiles amber',
  },
  {
    href: '/lab/context-window',
    title: 'Why the AI forgot what you said',
    blurb: 'Watch one chat fill a context window, lose the message that mattered, and get it back three different ways. Then run it yourself.',
    date: '2026-11-28',
    topic: 'AI',
    kind: 'Interactive',
    minutes: 3,
    image: '/lab/context-window.png',
    alt: 'An isometric box filled with small tiles, one group of them amber, with an owl sitting on its corner',
  },
];

/** the pieces shown on the /lab index */
export const listed = pieces.filter((p) => p.listed !== false);

export const fmtDate = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
