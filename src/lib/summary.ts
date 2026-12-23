/**
 * Fallbacks for entries that leave `description` or `cover` empty, read from the
 * Markdown body. Shared by the site and the editor so both show the same thing.
 */

const FENCE = /^(?:> ?)* {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^(?:> ?)* {0,3}\1[^\n]*$/gm;
const HEADING = /^#{1,6}\s/;
const IMAGE_ONLY = /^(?:!\[[^\]]*\]\([^)]*\)\s*)+$/;
// Quotes and callouts, lists, tables, raw HTML, rules: not prose a summary should start with.
const NOT_PROSE = /^(?:>|[-*+]\s|\d+[.)]\s|\||<|[-*_]{3,}\s*$)/;

function plain(markdown: string) {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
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
  const match = /!\[[^\]]*\]\(\s*<?([^\s)>]+)|<img\b[^>]*?\bsrc=["']([^"']+)/.exec(body.replace(FENCE, ''));
  return match?.[1] ?? match?.[2];
}
