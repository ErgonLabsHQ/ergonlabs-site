// Search and answer-engine metadata for the Lab. Each piece gets a TechArticle node (what it is, what it
// teaches, when it was published, who published it), a breadcrumb and, when the page shows questions and
// answers, an FAQPage node; the index gets a list of the pieces.
// The layout (layouts/Home.astro) adds these to the page's JSON-LD beside the organisation and the site.
// Keep `teaches` and `about` to things the page really shows: answer engines quote them.
import { pieces, listed } from './pieces';

type Node = Record<string, unknown>;

export interface PieceMeta {
  /** plain statements of what a reader learns, each true of the page as built */
  teaches: string[];
  /** the subjects, as people search for them */
  about: string[];
  /** the questions and answers shown on the page (components/lab/Faq.astro); markup may only repeat visible text */
  faq?: { q: string; a: string }[];
}

function crumbs(origin: string, trail: [string, string][]): Node {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${origin}${path}` })),
  };
}

/** JSON-LD for one Lab piece, looked up in the registry by its path. */
export function pieceSchema(href: string, origin: string, meta: PieceMeta): Node[] {
  const p = pieces.find((x) => x.href === href);
  if (!p) throw new Error(`no Lab piece registered at ${href}`);
  const url = `${origin}${href}`;
  return [
    {
      '@type': ['TechArticle', 'LearningResource'],
      '@id': `${url}#article`,
      headline: p.title,
      name: p.title,
      description: p.blurb,
      url,
      mainEntityOfPage: url,
      image: `${origin}${p.image}`,
      datePublished: p.date,
      dateModified: p.date,
      inLanguage: 'en',
      isAccessibleForFree: true,
      learningResourceType: 'Interactive explainer',
      interactivityType: 'active',
      timeRequired: `PT${p.minutes}M`,
      articleSection: p.topic,
      about: meta.about.map((name) => ({ '@type': 'Thing', name })),
      teaches: meta.teaches,
      author: { '@id': `${origin}/#organization` },
      publisher: { '@id': `${origin}/#organization` },
      isPartOf: { '@id': `${origin}/lab#collection` },
    },
    crumbs(origin, [
      ['Ergon Labs', '/'],
      ['Lab', '/lab'],
      [p.title, href],
    ]),
    ...(meta.faq?.length
      ? [
          {
            '@type': 'FAQPage',
            '@id': `${url}#questions`,
            mainEntity: meta.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
          },
        ]
      : []),
  ];
}

/** JSON-LD for the Lab index: the collection and its pieces in order. */
export function indexSchema(origin: string): Node[] {
  return [
    {
      '@type': 'CollectionPage',
      '@id': `${origin}/lab#collection`,
      url: `${origin}/lab`,
      name: 'Ergon Labs Lab',
      description: 'Interactive explanations of how AI systems behave in real products and how good interface design is made.',
      isPartOf: { '@id': `${origin}/#website` },
      publisher: { '@id': `${origin}/#organization` },
      mainEntity: {
        '@type': 'ItemList',
        // only what the index page shows
        itemListElement: listed.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.title, url: `${origin}${p.href}` })),
      },
    },
    crumbs(origin, [
      ['Ergon Labs', '/'],
      ['Lab', '/lab'],
    ]),
  ];
}
