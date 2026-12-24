/* Copies the static site into www/ so Capacitor can wrap it.
   The app runs the very same files GitHub Pages serves - one codebase,
   two ways of reaching it. */
import { mkdirSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out  = join(root, 'www');

const FILES = [
  'index.html', 'app.js', 'notes.js', 'config.js',
  'manifest.webmanifest', 'icon-192.png', 'icon-512.png', '404.html'
];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

let n = 0;
for (const f of FILES) {
  const from = join(root, f);
  if (!existsSync(from)) continue;
  copyFileSync(from, join(out, f));
  n++;
}
// The service worker belongs to the website, not to the packaged app:
// inside the app the files are already local, and a stale cache would
// quietly pin an old build.
console.log('www built with ' + n + ' files');
