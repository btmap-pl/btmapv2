import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PAGES, SITE_URL, pageAt, pageById } from '../shared/pages.ts';
import { pageFile, pageHtml, pageUrl, robotsTxt, sitemapXml } from '../shared/pageHtml.ts';

const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('every page has its own address, title and description that fit in search results', () => {
  for (const key of ['id', 'path', 'title', 'description', 'name'] as const)
    assert.equal(new Set(PAGES.map(page => page[key])).size, PAGES.length, `${key} repeats`);
  for (const page of PAGES) {
    assert.ok(page.title.length <= 65, `${page.id}: title has ${page.title.length} characters`);
    assert.ok(page.title.includes('BTMap'), `${page.id}: title without the name of the site`);
    assert.ok(page.description.length >= 70 && page.description.length <= 160, `${page.id}: description has ${page.description.length} characters`);
    // nginx redirects /btmap/<letters>/ to the address without the slash.
    assert.match(page.path, /^\/$|^\/btmap\/[a-z]+$/);
  }
});

test('an address leads to its page, with or without a slash at the end', () => {
  assert.equal(pageAt('/')?.id, 'map');
  assert.equal(pageAt('/btmap/stats')?.id, 'stats');
  assert.equal(pageAt('/btmap/logs/')?.id, 'logs');
  assert.equal(pageAt('/btmap'), undefined);
  assert.equal(pageAt('/btmap/nothing'), undefined);
});

test('the HTML of a page carries its own title, description and address, once', () => {
  const home = pageHtml(index, pageById('map')!);
  for (const page of PAGES) {
    // The build fills in the other pages from the finished home page.
    const html = pageHtml(home, page);
    assert.deepEqual(html.match(/<title>.*?<\/title>/g), [`<title>${page.title}</title>`]);
    assert.equal(html.split('name="description"').length, 2);
    assert.deepEqual(html.match(/rel="canonical" href="[^"]*"/g), [`rel="canonical" href="${pageUrl(page)}"`]);
    assert.ok(html.includes(`<meta property="og:url" content="${pageUrl(page)}" />`));
    assert.equal(html.includes('application/ld+json'), page.id === 'map');
    for (const other of PAGES) assert.equal(html.includes(`<a href="${other.path}">`), other !== page);
  }
  const data = home.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1];
  assert.equal(JSON.parse(data ?? '').name, 'BTMap');
});

test('texts are escaped, and a missing place in index.html stops the build', () => {
  const html = pageHtml(index, { ...PAGES[0], title: 'A & "B" <c> $1', path: '/btmap/x' });
  assert.ok(html.includes('<title>A &amp; &quot;B&quot; &lt;c&gt; $1</title>'));
  assert.throws(() => pageHtml('<html></html>', PAGES[0]), /page:head/);
});

test('the sitemap lists every page and robots.txt leads to it', () => {
  const addresses = [...sitemapXml().matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  assert.deepEqual(addresses, PAGES.map(pageUrl));
  assert.ok(robotsTxt().includes(`Sitemap: ${SITE_URL}/sitemap.xml`));
  assert.ok(!robotsTxt().includes('Disallow'));
  assert.deepEqual(PAGES.map(pageFile).slice(0, 2), ['index.html', 'btmap/coverage.html']);
});
