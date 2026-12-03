/**
 * stamp-version.mjs — Evita que el navegador mezcle archivos viejos y nuevos después de publicar.
 *
 * Agrega «?v=<versión>» a las hojas de estilo y módulos JavaScript propios:
 *   • index.html y admin/index.html  → <link href="css/…css"> y <script src="js/…js">
 *   • js/*.js                         → import … from './x.js'  e  import('./x.js')
 * Así, cada publicación usa direcciones nuevas y el navegador descarga todo de nuevo
 * (GitHub Pages guarda los archivos en caché ~10 minutos).
 *
 * Se ejecuta SOLO al publicar (GitHub Pages, Vercel, Netlify), sobre la copia que se publica.
 * Es idempotente: si se vuelve a ejecutar, reemplaza la versión anterior.
 *
 * Uso: node scripts/stamp-version.mjs [versión]   (por defecto: el commit de Git o la fecha)
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function detectVersion() {
  const env = process.env.GITHUB_SHA || process.env.VERCEL_GIT_COMMIT_SHA || process.env.COMMIT_REF;
  if (env) return env.slice(0, 10);
  try { return execSync('git rev-parse --short=10 HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); }
  catch { return Date.now().toString(36); }
}

const version = (process.argv[2] || detectVersion()).replace(/[^\w.-]/g, '');
const strip = (url) => url.replace(/\?v=[\w.-]*$/, '');

/** Atributos href/src relativos que apuntan a .css o .js propios (no externos ni vendor). */
function stampHtml(html) {
  return html.replace(/\b(href|src)="((?:\.\.\/)?(?:css|js)\/[^"?]+\.(?:css|js))(?:\?v=[\w.-]*)?"/g,
    (m, attr, url) => (url.includes('/vendor/') ? m : `${attr}="${url}?v=${version}"`));
}

/** Importaciones relativas entre módulos: from './x.js', import './x.js', import('./x.js'). */
function stampJs(code) {
  return code.replace(/(\b(?:from|import)\s*\(?\s*)(['"])(\.{1,2}\/[^'"]+?\.js)(?:\?v=[\w.-]*)?\2/g,
    (m, pre, q, url) => `${pre}${q}${strip(url)}?v=${version}${q}`);
}

let files = 0;
for (const rel of ['index.html', 'admin/index.html']) {
  const p = join(ROOT, rel);
  const before = readFileSync(p, 'utf8');
  const after = stampHtml(before);
  if (after !== before) { writeFileSync(p, after); files++; }
}
for (const name of readdirSync(join(ROOT, 'js'))) {
  if (!name.endsWith('.js')) continue; // la carpeta vendor/ no se toca
  const p = join(ROOT, 'js', name);
  const before = readFileSync(p, 'utf8');
  const after = stampJs(before);
  if (after !== before) { writeFileSync(p, after); files++; }
}
console.log(`✓ Versión ${version} aplicada a CSS y módulos JS (${files} archivos actualizados).`);
