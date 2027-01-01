import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { PAGES, pageAt } from './shared/pages.ts';
import { pageFile, pageHtml, robotsTxt, sitemapXml } from './shared/pageHtml.ts';

/** Gives every page its own HTML file with its title and description, and writes the sitemap and robots.txt. */
function pages(): Plugin {
  return {
    name: 'btmap-pages',
    enforce: 'post',
    transformIndexHtml: (html, { originalUrl }) => pageHtml(html, pageAt(originalUrl?.split('?')[0] ?? '/') ?? PAGES[0]),
    generateBundle(_, bundle) {
      const index = bundle['index.html'];
      if (index?.type !== 'asset') throw new Error('The build has no index.html');
      const html = String(index.source);
      for (const page of PAGES) if (page.path !== '/') this.emitFile({ type: 'asset', fileName: pageFile(page), source: pageHtml(html, page) });
      // The map's old address, still used by links to stations and by the admin panel. It names / as the page to list.
      this.emitFile({ type: 'asset', fileName: 'btmap.html', source: html });
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml() });
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt() });
    },
  };
}

export default defineConfig({
  plugins: [react(), pages()],
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    watch: { ignored: ['**/.local/**', '**/.local-backup/**', '**/data/**'] },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    proxy: { '/api': 'http://127.0.0.1:3001' },
  },
  build: {
    rollupOptions: {
      output: { manualChunks: { map: ['leaflet', 'react-leaflet'] } },
    },
  },
});