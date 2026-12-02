/**
 * Build a single-file, offline copy of the calculator.
 *
 * The portal app is the primary artifact. This bundle exists so the same UI can
 * be opened from a file:// URL or sent as an attachment when a portal route is
 * unavailable. It inlines the pure modules and the UI script; there is no build
 * framework and no runtime dependency.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const read = (relative) => readFile(path.join(root, relative), 'utf8');
const readBinary = (relative) => readFile(path.join(root, relative));
const [rates, calculator, app, css, html, faviconSvg, faviconIco, appleIcon] = await Promise.all([
  read('lib/sdge-rates.js'),
  read('lib/calculator.js'),
  read('public/app.js'),
  read('public/style.css'),
  read('public/index.html'),
  readBinary('public/favicon.svg'),
  readBinary('public/favicon.ico'),
  readBinary('public/apple-touch-icon.png'),
]);

const withoutExports = (source) => source.replace(/^export /gm, '');
const withoutImports = (source) => source.replace(/^import[\s\S]*?;\n/gm, '');

const bundle = `(() => {
${withoutExports(rates)}
${withoutExports(calculator)}
${withoutImports(app)}
})();`;

const standalone = html
  .replace(
    '    <link rel="icon" href="/favicon.ico" sizes="32x32" />',
    () => `    <link rel="icon" href="data:image/x-icon;base64,${faviconIco.toString('base64')}" sizes="32x32" />`
  )
  .replace(
    '    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
    () => `    <link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${faviconSvg.toString('base64')}" />`
  )
  .replace(
    '    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
    () => `    <link rel="apple-touch-icon" href="data:image/png;base64,${appleIcon.toString('base64')}" />`
  )
  .replace(
    '    <link rel="stylesheet" href="/style.css" />',
    () => `    <style>\n${css}\n    </style>`
  )
  .replace(
    '    <script type="module" src="/app.js"></script>',
    () => `    <script>\n${bundle}\n    </script>`
  );

await mkdir(path.join(root, 'dist'), { recursive: true });
const output = path.join(root, 'dist', 'ev-charging-cost.html');
await writeFile(output, standalone, 'utf8');
console.log(`wrote ${path.relative(root, output)} (${standalone.length} bytes)`);
