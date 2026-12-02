/**
 * Assemble the static site for Cloudflare Pages.
 *
 * The portal server serves `public/` at `/` and `lib/` at `/lib/`.
 * Pages needs the same layout in one output directory, so this script:
 *   public/*      -> out/
 *   lib/*.js      -> out/lib/   (only the browser-safe modules)
 * and fails loudly if an expected file is missing.
 */

import { cp, mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'out');

const browserModules = ['calculator.js', 'sdge-rates.js'];

const mustExist = async (relative) => {
  try {
    await stat(path.join(root, relative));
  } catch {
    throw new Error(`missing required file: ${relative}`);
  }
};

await mustExist('public/index.html');
await mustExist('public/app.js');
await mustExist('public/style.css');
for (const module of browserModules) await mustExist(`lib/${module}`);

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, 'lib'), { recursive: true });

await cp(path.join(root, 'public'), out, { recursive: true });
for (const module of browserModules) {
  await cp(path.join(root, 'lib', module), path.join(out, 'lib', module));
}

console.log(`wrote ${path.relative(root, out)}/ for Cloudflare Pages`);
