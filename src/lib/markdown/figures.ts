import { statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineHastPlugin } from 'satteri';
import { h, inline, type Hast } from '../blocks/shared.ts';
import { imageSize, type Size } from './image-size.ts';

/**
 * An image on its own line with a title becomes a captioned figure:
 *
 *   ![alt](/images/stack.png "Stack หลัง overflow, `rbp` ถูกทับแล้ว ที่มา [writeup](https://example.com)")
 *
 * In the caption backticks render as inline code, [text](url) and a bare https://… as links.
 * The title no longer shows as a tooltip.
 *
 * Every image, captioned or not, is then told how to load: its width and height when the file is
 * in public/, so the text below does not jump when it arrives, and to wait until the reader is
 * near unless it is the first one on the page.
 */

// ASCII only: a URL followed directly by Thai text ends where the Thai starts.
const BARE_URL = /https?:\/\/[\w\-.~:/?#[\]@!$&()*+,;=%]+/g;

/** `https://a.b/c).` -> `https://a.b/c`: punctuation that closes the sentence, or a bracket opened before the URL, is not part of it. */
function trimUrl(url: string) {
  for (;;) {
    const unopened = url.endsWith(')') && url.split('(').length < url.split(')').length;
    if (!unopened && !/[.,;:!?]$/.test(url)) return url;
    url = url.slice(0, -1);
  }
}

function autolink(node: Hast): Hast[] {
  if (node.type !== 'text' || !node.value) return [node];
  const out: Hast[] = [];
  let last = 0;
  const push = (value: string) => value && out.push({ type: 'text', value });
  for (const match of node.value.matchAll(BARE_URL)) {
    const url = trimUrl(match[0]);
    push(node.value.slice(last, match.index));
    out.push(h('a', { href: url }, url));
    last = match.index + url.length;
  }
  push(node.value.slice(last));
  return out;
}

const captions = defineHastPlugin({
  name: 'pwnarealm-figures',
  element: {
    filter: ['p'],
    visit(node) {
      const content = ((node as Hast).children ?? []).filter((c) => c.type !== 'text' || c.value?.trim());
      if (content.length !== 1) return;
      // The image may be wrapped in a link: [![alt](src "caption")](href)
      const [only] = content;
      const img = only.tagName === 'a' && only.children?.length === 1 ? only.children[0] : only;
      if (img.tagName !== 'img') return;
      const { title, ...properties } = img.properties ?? {};
      if (typeof title !== 'string' || !title.trim()) return;

      const bare = { ...img, properties };
      return h(
        'figure',
        {},
        only === img ? bare : { ...only, children: [bare] },
        // A [[term]] stays as written: the glossary plugin, which runs later, gives it its tooltip.
        h('figcaption', {}, inline(title.trim(), true).flatMap(autolink)),
      ) as never;
    },
  },
});

const PUBLIC = fileURLToPath(new URL('../../../public/', import.meta.url));
/** Sizes by file, read again only when the file changed: the editor's preview renders on every keystroke. */
const sizes = new Map<string, { mtime: number; size: Size | undefined }>();

/** The size of `/images/a.png` as the file in public/ has it; undefined when there is no such file. */
function publicSize(src: string): Size | undefined {
  let file: string;
  try {
    file = join(PUBLIC, decodeURI(src.replace(/[?#].*$/, '')));
  } catch {
    // A stray % in the address.
    return undefined;
  }
  if (!file.startsWith(PUBLIC) || file.endsWith(sep)) return undefined;
  // A missing file is the link checker's to report; here it only means no size is known.
  const mtime = statSync(file, { throwIfNoEntry: false })?.mtimeMs;
  if (mtime === undefined) return undefined;
  const known = sizes.get(file);
  if (known?.mtime === mtime) return known.size;
  const size = imageSize(file);
  sizes.set(file, { mtime, size });
  return size;
}

/** A plugin per document: `seen` is how an image knows it is not the first. */
const arrival = () => {
  let seen = 0;
  return defineHastPlugin({
    name: 'pwnarealm-image-loading',
    element: {
      filter: ['img'],
      visit(node, ctx) {
        const { src, width, height, loading, decoding } = node.properties;
        if (decoding === undefined) ctx.setProperty(node, 'decoding', 'async');
        // The first image is likely on screen as the page opens; it must not wait for a scroll.
        if (seen++ > 0 && loading === undefined) ctx.setProperty(node, 'loading', 'lazy');
        // With both numbers the browser keeps the room free before the file arrives. The page's
        // styles (max-width: 100%, height: auto) still shrink a wide image and never enlarge a small one.
        if (typeof src !== 'string' || !/^\/(?!\/)/.test(src) || width !== undefined || height !== undefined) return;
        const size = publicSize(src);
        if (!size) return;
        ctx.setProperty(node, 'width', size.width);
        ctx.setProperty(node, 'height', size.height);
      },
    },
  });
};

/** Captions first: they rebuild the paragraph an image stands in, and the attributes go on what they built. */
export const figures = [captions, arrival];
