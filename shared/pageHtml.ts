import { PAGES, SITE_URL, type Page } from './pages.ts';

/**
 * What search engines and link previews read before any script runs. index.html has two places for it,
 * each between a pair of comments; the build fills them in and writes one HTML file for every page.
 */
const HEAD = /(<!-- page:head -->)[\s\S]*?(<!-- \/page:head -->)/;
const TEXT = /(<!-- page:text -->)[\s\S]*?(<!-- \/page:text -->)/;

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const pageUrl = (page: Page) => SITE_URL + page.path;

/** Tells Google the name to show above the address of the site. */
const SITE_DATA = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'BTMap',
  alternateName: ['btmap.pl', 'BTMap v2'],
  url: `${SITE_URL}/`,
  inLanguage: ['pl', 'en', 'uk'],
  publisher: {
    '@type': 'Organization',
    name: 'BTMap',
    url: `${SITE_URL}/`,
    logo: `${SITE_URL}/icons/icon-512.png`,
    sameAs: ['https://github.com/btmap-pl'],
  },
};

function head(page: Page): string {
  const title = escapeHtml(page.title), description = escapeHtml(page.description), url = pageUrl(page);
  return [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    ...(page.path === '/' ? [`<script type="application/ld+json">${JSON.stringify(SITE_DATA).replace(/</g, '\\u003c')}</script>`] : []),
  ].map(line => `    ${line}`).join('\n');
}

/** Shown without JavaScript: what the page is about and links to the others. */
function text(page: Page): string {
  const links = PAGES.filter(other => other !== page).map(other => `<li><a href="${other.path}">${escapeHtml(other.name)}</a></li>`).join('');
  return `<h1>${escapeHtml(page.name)}</h1><p>${escapeHtml(page.description)}</p><p>Ta strona potrzebuje JavaScriptu.</p><ul>${links}</ul>`;
}

/** index.html with the title, description and address of the given page. */
export function pageHtml(html: string, page: Page): string {
  if (!HEAD.test(html) || !TEXT.test(html)) throw new Error('index.html has lost its page:head or page:text comments');
  return html
    .replace(HEAD, (_, open, close) => `${open}\n${head(page)}\n    ${close}`)
    .replace(TEXT, (_, open, close) => `${open}${text(page)}${close}`);
}

/** File in the build that nginx serves at the page's address (see nginx.conf). */
export const pageFile = (page: Page) => page.path === '/' ? 'index.html' : `${page.path.slice(1)}.html`;

export const sitemapXml = () => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${PAGES.map(page => `  <url><loc>${pageUrl(page)}</loc></url>`).join('\n')}
</urlset>
`;

// /api/ stays open: Google runs the page like a browser and needs the data to see what is on it.
export const robotsTxt = () => `User-agent: *
Allow: /

Sitemap: ${SITE_URL}/sitemap.xml
`;
