import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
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
import { hexValues } from './src/lib/markdown/hex.ts';
import { glossary } from './src/lib/markdown/glossary.ts';
import { blocks, checksecLine } from './src/lib/markdown/blocks.ts';
import { diagrams } from './src/lib/markdown/diagrams.ts';
import { headingAnchors } from './src/lib/markdown/headings.ts';
import { accessible } from './src/lib/markdown/accessible.ts';
import { dropBrokenCodeMeta } from './src/lib/markdown/code-meta.ts';
import adminEditor from './integrations/admin-editor.ts';

/**
 * The files that decide what a Markdown body renders to, apart from the body itself.
 *
 * Astro keeps each entry's rendered HTML (.astro/data-store.json, which a deploy host may cache
 * too) and renders it again only when the entry's own file changes or when this config, written
 * out as JSON without `integrations` and `vite`, differs from last time. Plugins are functions
 * and leave no trace in that JSON, so an edit to a block, a plugin or the glossary would keep
 * the old HTML in every lesson that did not change itself. Two things below prevent that: a
 * digest of these files inside the JSON, and a dev server that restarts when one of them is saved.
 *
 * It is also why this file is .ts and not .mjs. Astro imports an .mjs config with Node, which
 * hands back the plugin modules it loaded the first time on every restart; a .ts config goes
 * through Vite, which loads it afresh with everything it imports.
 */
const src = fileURLToPath(new URL('./src', import.meta.url));
const renderSources = [
  join(src, 'content/glossary.yaml'),
  ...['lib/blocks', 'lib/markdown'].flatMap((dir) =>
    readdirSync(join(src, dir), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name)),
  ),
].sort();
const renderDigest = renderSources
  .reduce((hash, file) => hash.update(readFileSync(file)), createHash('sha256'))
  .digest('hex');

/**
 * When each post and lesson last changed, by URL path: `updated`, or `date` where there is none.
 * The sitemap is written after the build, where content collections can no longer be asked, so the
 * frontmatter is read from the files; an entry's URL is its path under the folder (src/content.config.ts).
 */
function lastModified() {
  const dates = new Map<string, string>();
  for (const [folder, route] of [['posts', 'blog'], ['pwnbook', 'pwnbook']]) {
    const base = join(src, 'content', folder);
    for (const entry of readdirSync(base, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      const file = join(entry.parentPath, entry.name);
      const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(file, 'utf8'));
      if (!frontmatter) continue;
      const { updated, date } = parseYaml(frontmatter[1]) ?? {};
      // A lesson may have neither (and `new Date(null)` would be 1970).
      const changed = new Date(updated ?? date ?? NaN);
      if (Number.isNaN(changed.valueOf())) continue;
      const id = relative(base, file).replaceAll(sep, '/').replace(/\.md$/, '');
      dates.set(`/${route}/${id}/`, changed.toISOString());
    }
  }
  return dates;
}
let modified: Map<string, string> | undefined;

// Order matters: `checksec:` lines are read before the glossary marks terms inside them, `blocks`
// and `diagrams` replace fences before Expressive Code (appended by its integration) sees them, headingAnchors
// comes after the glossary so a marked term in a heading is already there, and externalLinks
// runs after everything that writes a link (captions, glossary definitions, notes in blocks).
const processor = satteri({
  hastPlugins: [callouts, figures, hexValues, checksecLine, glossary, blocks, diagrams, headingAnchors, accessible, externalLinks],
});
// `options` is the one part of the processor that Astro keeps as it is and writes into that JSON.
Object.assign(processor.options, { renderDigest });

export default defineConfig({
  site: 'https://pwnarealm.com',
  trailingSlash: 'always',
  // HTML-aware whitespace: keeps the space between inline elements in Thai/English prose.
  compressHTML: true,
  integrations: [
    // Local-only writing tool: /admin exists only while `npm run dev` runs.
    adminEditor(),
    {
      name: 'pwnarealm-render-sources',
      hooks: {
        // A changed watch file restarts the dev server, which loads this config, and the digest, again.
        'astro:config:setup': ({ addWatchFile }) => renderSources.forEach((file) => addWatchFile(file)),
      },
    },
    expressiveCode({
      themes: ['github-dark-default', 'github-light-default'],
      themeCssSelector: (theme) => (theme.type === 'dark' ? '.dark' : ':root:not(.dark)'),
      useDarkModeMediaQuery: false,
      plugins: [pluginLineNumbers(), pluginCollapsibleSections(), dropBrokenCodeMeta],
      shiki: {
        // The old site used `x86asm`/`assembly` fences; map them to Shiki's asm grammar.
        langAlias: { x86asm: 'asm', assembly: 'asm', nasm: 'asm', sh: 'bash', shell: 'bash' },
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
        // The themes' own gutter colour is about 3:1 on the light theme and 4.1:1 on the dark one.
        lineNumbers: { foreground: 'var(--text-muted)' },
      },
    }),
    react(),
    sitemap({
      serialize(item) {
        modified ??= lastModified();
        // An id may hold Thai letters, which the URL carries percent-encoded.
        const lastmod = modified.get(decodeURI(new URL(item.url).pathname));
        return lastmod ? { ...item, lastmod } : item;
      },
    }),
  ],
  markdown: { processor },
  vite: {
    plugins: [tailwindcss()],
  },
});
