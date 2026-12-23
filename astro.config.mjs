// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import expressiveCode from 'astro-expressive-code';
import { pluginLineNumbers } from '@expressive-code/plugin-line-numbers';
import { pluginCollapsibleSections } from '@expressive-code/plugin-collapsible-sections';
import { satteri } from '@astrojs/markdown-satteri';
import { callouts } from './src/lib/markdown/callouts.ts';
import { externalLinks } from './src/lib/markdown/external-links.ts';
import { figures } from './src/lib/markdown/figures.ts';
import { diagrams } from './src/lib/markdown/diagrams.ts';
import { dropEmptyTextMarkers } from './src/lib/markdown/empty-text-markers.ts';
import adminEditor from './integrations/admin-editor.ts';

export default defineConfig({
  site: 'https://pwnarealm.com',
  trailingSlash: 'always',
  // HTML-aware whitespace: keeps the space between inline elements in Thai/English prose.
  compressHTML: true,
  integrations: [
    // Local-only writing tool: /admin exists only while `npm run dev` runs.
    adminEditor(),
    expressiveCode({
      themes: ['github-dark-default', 'github-light-default'],
      themeCssSelector: (theme) => (theme.type === 'dark' ? '.dark' : ':root:not(.dark)'),
      useDarkModeMediaQuery: false,
      plugins: [pluginLineNumbers(), pluginCollapsibleSections(), dropEmptyTextMarkers],
      shiki: {
        // The old site used `x86asm`/`assembly` fences; map them to Shiki's asm grammar.
        langAlias: { x86asm: 'asm', assembly: 'asm', nasm: 'asm', gdb: 'asm', sh: 'bash', shell: 'bash' },
      },
      defaultProps: {
        showLineNumbers: false,
        overridesByLang: { 'c,cpp,python,py,asm,x86asm,assembly,nasm,js,ts,rust': { showLineNumbers: true } },
      },
      styleOverrides: {
        borderRadius: '0.5rem',
        codeFontSize: '0.875rem',
        codeLineHeight: '1.65',
        codeFontFamily: "'JetBrains Mono Variable', ui-monospace, monospace",
        uiFontFamily: "'Inter Variable', 'Noto Sans Thai Variable', sans-serif",
      },
    }),
    react(),
    sitemap({ filter: (page) => !page.includes('/admin') }),
  ],
  markdown: {
    processor: satteri({ hastPlugins: [diagrams, callouts, externalLinks, figures] }),
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
