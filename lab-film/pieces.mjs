// Where each lab piece keeps its film timeline. pieces.json maps the page's path under /lab to its scene
// folder in src/lab (voice.py reads the same file).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCENE = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'pieces.json'), 'utf8'));

export function filmPath(root, slug) {
  const scene = SCENE[slug];
  if (!scene) throw new Error(`unknown lab piece "${slug}". Known: ${Object.keys(SCENE).join(', ')}`);
  return join(root, 'src/lab', scene, 'film.json');
}
