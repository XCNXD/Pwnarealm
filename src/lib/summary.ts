/**
 * Fallbacks for entries that leave `description` or `cover` empty, read from the
 * Markdown body. Shared by the site and the editor so both show the same thing.
 */
import { TERM_LINK } from './blocks/shared.ts';

const FENCE = /^(?:> ?)* {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^(?:> ?)* {0,3}\1[^\n]*$/gm;
const HEADING = /^#{1,6}\s/;

const TITLE = String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`;
/**
 * What follows `]` in a link or image: `(target)`, `(<target>)` or `(target "title")`. A `)` inside
 * the quoted title, as in a caption that holds a link of its own, does not end it. Anything else up
 * to the next `)` still counts, so a mistyped target is seen (and reported by the editor) too.
 */
const TAIL = String.raw`\((?:\s*(?:<[^>\n]*>|(?:[^\s()]|\([^\s()]*\))*)(?:\s+(?:${TITLE}))?\s*|[^)\n]*)\)`;
const IMAGE = String.raw`!\[[^\]\n]*\]${TAIL}`;
const IMAGES = new RegExp(IMAGE, 'g');
const IMAGE_ONLY = new RegExp(String.raw`^(?:${IMAGE}\s*)+$`);
const TEXT_LINKS = new RegExp(String.raw`\[([^\]\n]*)\]${TAIL}`, 'g');
// The text of a link may hold images, [![alt](src "caption")](href); they are reported as links of their own.
const LINK = new RegExp(String.raw`(!?)\[((?:${IMAGE}|[^\[\]\n])*)\](${TAIL})`, 'dg');
const PARTS = new RegExp(String.raw`^\(\s*(.*?)(?:\s+(${TITLE}))?\s*\)$`, 'd');

export interface MarkdownLink {
  /** Offset and length of the whole `[text](target "title")`. */
  index: number;
  length: number;
  image: boolean;
  /** Where it points, without the title and the optional <angle brackets>. */
  target: string;
  /** The quoted title without its quotes, and where it starts; an image's title is its caption. */
  title: string;
  titleIndex: number;
}

/** Every Markdown link and image in the text, in reading order. */
export function markdownLinks(markdown: string, offset = 0): MarkdownLink[] {
  const found: MarkdownLink[] = [];
  for (const match of markdown.matchAll(LINK)) {
    const [whole, bang, text, tail] = match;
    // Groups 2 and 3 always take part in a match, and the title's indices are read only when it matched.
    const [tailStart] = match.indices![3]!;
    const parts = PARTS.exec(tail)!;
    found.push({
      index: offset + match.index,
      length: whole.length,
      image: bang === '!',
      target: parts[1].replace(/^<(.*)>$/, '$1'),
      title: parts[2]?.slice(1, -1) ?? '',
      titleIndex: parts[2] ? offset + tailStart + parts.indices![2]![0] + 1 : -1,
    });
    if (text.includes('![')) found.push(...markdownLinks(text, offset + match.indices![2]![0]));
  }
  return found;
}

// Quotes and callouts, lists, tables, raw HTML, rules: not prose a summary should start with.
const NOT_PROSE = /^(?:>|[-*+]\s|\d+[.)]\s|\||<|[-*_]{3,}\s*$)/;
const TERM_LINKS = new RegExp(TERM_LINK, 'g');

function plain(markdown: string) {
  return markdown
    .replace(IMAGES, '')
    // A glossary term marked by hand reads as the page shows it: `[[got|ตาราง GOT]]` -> ตาราง GOT
    .replace(TERM_LINKS, (_, name: string, shown?: string) => (shown ?? name).trim())
    .replace(TEXT_LINKS, '$1')
    .replace(/\[\^[^\]]+\]/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*{1,3}|~~/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Cut at a word boundary. Thai has no spaces between words, so the segmenter finds them. */
function truncate(text: string, max: number) {
  if (text.length <= max) return text;
  let out = '';
  for (const { segment } of new Intl.Segmenter('th', { granularity: 'word' }).segment(text)) {
    if (out.length + segment.length > max) break;
    out += segment;
  }
  return `${out.replace(/[\s,;:([]+$/, '')}…`;
}

/** The first paragraph of running text, as plain text. */
export function excerpt(body: string, max = 160) {
  for (const block of body.replace(FENCE, '').split(/\n\s*\n/)) {
    const lines = block
      .split('\n')
      // A trailing backslash is a hard line break, not text.
      .map((l) => l.trim().replace(/\\$/, ''))
      .filter((l) => l && !HEADING.test(l) && !IMAGE_ONLY.test(l));
    if (lines.length === 0 || NOT_PROSE.test(lines[0])) continue;
    const text = plain(lines.join(' '));
    if (text) return truncate(text, max);
  }
  return '';
}

/** URL of the first image in the body (Markdown or <img>), ignoring code examples. */
export function firstImage(body: string) {
  const text = body.replace(FENCE, '');
  const image = markdownLinks(text).find((link) => link.image && link.target);
  const tag = /<img\b[^>]*?\bsrc=["']([^"']+)/.exec(text);
  return image && (!tag || image.index < tag.index) ? image.target : tag?.[1];
}
