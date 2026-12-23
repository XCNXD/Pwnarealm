import type { MarkdownHeading } from 'astro';

export interface OutlineItem {
  slug: string;
  label: string;
  /** 0 for the shallowest heading the page uses, 1 and 2 for the levels below it. */
  level: number;
}

// Lesson headings often start with an emoji ("📌 ret2win ?"); drop it from the outline label only.
const LEADING_EMOJI = /^(?:\p{Extended_Pictographic}[\uFE0F\u200D]*)+\s*/u;

/** "On this page": `#` to `###`, indented from whichever level the author started at. */
export function outline(headings: MarkdownHeading[]): OutlineItem[] {
  // Footnotes add a screen-reader-only "Footnotes" heading; it is not part of the outline.
  const kept = headings.filter((h) => h.depth <= 3 && h.slug !== 'footnote-label');
  const top = Math.min(...kept.map((h) => h.depth));
  return kept.map((h) => ({ slug: h.slug, label: h.text.replace(LEADING_EMOJI, '') || h.text, level: h.depth - top }));
}
