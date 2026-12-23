/**
 * After «expo export --platform web»: the website is one app in one HTML file, the same for every address. This makes
 *   app.html          the same file for everything that belongs to somebody (invitations, plans, profiles): not for search
 *   index.html        the front page, with its words in the page itself
 *   personvern.html … the open pages, with a title, a description and the whole text
 * vercel.json sends each address to the right one. The text shows only where the app doesn't run (no JavaScript).
 * Run: node scripts/open-pages.mjs [dist]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const ts = createRequire(import.meta.url)('typescript');
const SITE = 'https://samlegjengen.no';
const NAME = 'Samle gjengen';

/** A file of plain texts from the app, whatever version of Node builds the site. */
async function load(path) {
  const js = ts.transpileModule(readFileSync(new URL(path, root), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
}

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const p = (s) => `<p>${escape(s)}</p>`;

/** Puts something in place of the one match there must be: a changed template stops the build instead of the search. */
function swap(html, pattern, to) {
  const found = html.match(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`))?.length ?? 0;
  if (found !== 1) throw new Error(`open-pages: ${pattern} found ${found} times in index.html`);
  return html.replace(pattern, () => to);
}

const STYLE = `<style>
      .js #text { display: none; }
      #text { max-width: 640px; margin: 0 auto; padding: 32px 20px 64px; font: 17px/1.6 system-ui, sans-serif; color: #16120f; }
      html:not(.js) body { overflow: auto; }
      @media (prefers-color-scheme: dark) { #text { color: #f4f2ef; } #text a { color: #ff8fa3; } }
    </style>
    <script>document.documentElement.className = 'js';</script>
  </head>`;

export function page(shell, { path, title, description, body, extra = '' }) {
  const url = `${SITE}${path}`;
  let html = swap(shell, /<title>[^<]*<\/title>/, `<title>${escape(title)}</title>\n    <link rel="canonical" href="${url}" />`);
  html = swap(html, /<meta name="description" content="[^"]*" ?\/?>/, `<meta name="description" content="${escape(description)}" />`);
  html = swap(html, /<meta property="og:url" content="[^"]*" ?\/?>/, `<meta property="og:url" content="${url}" />`);
  html = swap(html, /<meta property="og:title" content="[^"]*" ?\/?>/, `<meta property="og:title" content="${escape(title)}" />`);
  html = swap(html, /<meta property="og:description" content="[^"]*" ?\/?>/, `<meta property="og:description" content="${escape(description)}" />`);
  html = swap(html, /<\/head>/, `${extra}${STYLE}`);
  return swap(html, /<div id="root"><\/div>/, `<main id="text">\n${body}\n    </main>\n    <div id="root"></div>`);
}

export function appPage(shell) {
  return swap(shell, /<\/title>/, '</title>\n    <meta name="robots" content="noindex" />');
}

export async function pages(shell) {
  const { FRONT, OPEN_PAGES } = await load('src/lib/frontText.ts');
  const { LEGAL, PRIVACY, TERMS, SUPPORT, CHILD_SAFETY } = await load('src/lib/legal.ts');
  const links = OPEN_PAGES.map((o) => `<a href="${o.path}">${escape(o.title)}</a>`).join(' · ');
  const front = [
    `<h1>${escape(FRONT.heading)}</h1>`,
    ...FRONT.intro.map(p),
    '<h2>Slik fungerer det</h2>',
    `<ol>${FRONT.steps.map(([a, b]) => `<li><strong>${escape(a)}</strong>: ${escape(b)}</li>`).join('')}</ol>`,
    '<h2>Alt om planen på ett sted</h2>',
    `<ul>${FRONT.inside.map(([a, b]) => `<li><strong>${escape(a)}</strong>: ${escape(b)}</li>`).join('')}</ul>`,
    `<p>${links}</p>`,
  ].join('\n');
  const about = JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebSite', name: NAME, url: `${SITE}/`, inLanguage: 'nb-NO', description: FRONT.description }).replace(/</g, '\\u003c');

  const out = {
    'app.html': appPage(shell),
    'index.html': page(shell, { path: '/', title: FRONT.title, description: FRONT.description, body: front, extra: `<script type="application/ld+json">${about}</script>\n    ` }),
  };
  const texts = { '/personvern': PRIVACY, '/vilkar': TERMS, '/support': SUPPORT, '/barnesikkerhet': CHILD_SAFETY };
  for (const o of OPEN_PAGES) {
    const body = [
      `<p><a href="/">${NAME}</a></p>`,
      `<h1>${escape(o.title)}</h1>`,
      p(`Sist oppdatert ${LEGAL.updated}`),
      ...texts[o.path].flatMap((s) => [`<h2>${escape(s.title)}</h2>`, ...s.paragraphs.map(p)]),
      ...(LEGAL.contactEmail ? [`<h2>Kontakt</h2>`, `<p>Spørsmål? Skriv til <a href="mailto:${escape(LEGAL.contactEmail)}">${escape(LEGAL.contactEmail)}</a>.</p>`] : []),
    ].join('\n');
    out[`${o.path.slice(1)}.html`] = page(shell, { ...o, title: `${o.title} – ${NAME}`, body });
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dist = pathToFileURL(`${resolve(process.argv[2] ?? 'dist')}/`);
  const shell = readFileSync(new URL('index.html', dist), 'utf8');
  if (shell.includes('id="text"')) throw new Error('open-pages: already done in this folder');
  const made = await pages(shell);
  for (const [name, html] of Object.entries(made)) writeFileSync(new URL(name, dist), html);
  console.log(`open-pages: ${Object.keys(made).join(', ')}`);
}
