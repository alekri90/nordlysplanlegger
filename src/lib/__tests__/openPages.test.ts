import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { FRONT, OPEN_PAGES } from '../frontText.ts';
import { PRIVACY } from '../legal.ts';

const file = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
type Build = { pages(shell: string): Promise<Record<string, string>> };

describe('what search engines get', () => {
  it('the front page says the same without the app as with it', () => {
    const landing = file('src/components/landing/Landing.web.tsx');
    for (const text of [FRONT.heading, ...FRONT.intro, ...FRONT.steps.flat(), ...FRONT.inside.flat()]) assert.ok(landing.includes(text), text);
  });

  it('five pages with their own title and address; everything else is kept out', async () => {
    const { pages } = (await import(new URL('../../../scripts/open-pages.mjs', import.meta.url).href)) as Build;
    const made = await pages(file('public/index.html'));
    assert.deepEqual(Object.keys(made).sort(), ['app.html', 'index.html', ...OPEN_PAGES.map((p) => `${p.path.slice(1)}.html`)].sort());
    assert.match(made['app.html'], /<meta name="robots" content="noindex" \/>/);
    assert.ok(!made['app.html'].includes('id="text"') && made['app.html'].includes('<div id="root"></div>'));
    const titles = new Set<string>();
    for (const [name, html] of Object.entries(made)) {
      if (name === 'app.html') continue;
      const path = name === 'index.html' ? '/' : `/${name.replace('.html', '')}`;
      assert.ok(html.includes(`<link rel="canonical" href="https://samlegjengen.no${path}" />`), name);
      assert.ok(!html.includes('noindex'), name);
      assert.equal(html.match(/<h1>/g)?.length, 1, name);
      titles.add(html.match(/<title>([^<]*)<\/title>/)![1]);
    }
    assert.equal(titles.size, OPEN_PAGES.length + 1);
    assert.ok(made['personvern.html'].includes(PRIVACY[0].paragraphs[0]) && made['personvern.html'].includes(PRIVACY.at(-1)!.title));
  });

  it('the site map lists exactly those pages, and vercel.json sends them to their own file', () => {
    const urls = [...file('public/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();
    assert.deepEqual(urls, ['/', ...OPEN_PAGES.map((p) => p.path)].map((p) => `https://samlegjengen.no${p}`).sort());
    const { rewrites } = JSON.parse(file('vercel.json')) as { rewrites: { source: string; destination: string }[] };
    assert.equal(rewrites.at(-2)!.source, `/:page(${OPEN_PAGES.map((p) => p.path.slice(1)).join('|')})`);
    assert.equal(rewrites.at(-1)!.destination, '/app.html');
  });

  it('robots.txt shuts nothing out: link previews read it too', () => assert.ok(!/^Disallow: *\S/m.test(file('public/robots.txt'))));
});

describe('links that open the app', () => {
  it('are the same on iPhone and Android', () => {
    const android = file('app.config.ts').match(/LINK_PATHS = \[([^\]]+)\]/)![1].match(/'([^']+)'/g)!.map((s) => s.slice(1, -1)).sort();
    const { applinks } = JSON.parse(file('public/.well-known/apple-app-site-association')) as { applinks: { details: { components: { '/': string }[] }[] } };
    assert.deepEqual(applinks.details[0].components.map((c) => c['/'].replace(/\*$/, '')).sort(), android);
  });
});
