/**
 * What the frontmatter and data files have to look like. `content.config.ts` builds the
 * collections from these, and the editor checks files against the same ones before publishing,
 * so what it accepts is what the build accepts.
 */
import { z } from 'astro/zod';

const credit = z
  .object({
    title: z.string(),
    // A full web address: the page links to it.
    url: z.url({ protocol: /^https?$/ }),
    author: z.string().optional(),
  })
  .optional();

/**
 * Who wrote the page, when it is not the owner of the site. `author: Name` is short for `author: { name: Name }`,
 * read here rather than as a union so a bad `url` is still reported at `author.url`.
 */
const author = z.preprocess(
  (value) => (typeof value === 'string' ? { name: value } : value),
  z
    .object({
      name: z.string().min(1),
      // Their profile or site: the name links to it.
      url: z.url({ protocol: /^https?$/ }).optional(),
    })
    .optional(),
);

const download = z.object({ name: z.string(), url: z.string() });

/** Pwnbook lessons, Pawnyable style: ordered lessons grouped by folder (section). */
export const lessonSchema = z.object({
  title: z.string(),
  description: z.string().optional(),
  order: z.number().default(0),
  cover: z.string().optional(),
  draft: z.boolean().default(false),
  /** First published; optional because lessons migrated from the old site never recorded it. */
  date: z.coerce.date().optional(),
  updated: z.coerce.date().optional(),
  downloads: z.array(download).default([]),
  author,
  credit,
  /** `false`: glossary terms are marked only where the text says `[[term]]`. */
  glossary: z.boolean().default(true),
});

/** Pwnbook sections; `id` is the folder path under src/content/pwnbook. */
export const sectionSchema = z.object({
  title: z.string(),
  description: z.string().optional(),
  order: z.number().default(0),
});

/** Blog: articles, writeups, notes. */
export const postSchema = z.object({
  title: z.string(),
  date: z.coerce.date(),
  updated: z.coerce.date().optional(),
  description: z.string().optional(),
  category: z.string().default('Article'),
  tags: z.array(z.string()).default([]),
  cover: z.string().optional(),
  /** Manual position set by dragging in /admin/. Posts without it come first, newest on top. */
  order: z.number().optional(),
  draft: z.boolean().default(false),
  downloads: z.array(download).default([]),
  author,
  credit,
  /** `false`: glossary terms are marked only where the text says `[[term]]`. */
  glossary: z.boolean().default(true),
});

/** Words explained on hover in articles (src/lib/markdown/glossary.ts) and listed on /glossary/. */
export const glossarySchema = z.object({
  term: z.string(),
  aliases: z.array(z.string()).default([]),
  /** One or two sentences; `code` and [text](url) work. */
  short: z.string(),
  /** The lesson that teaches it. */
  link: z.string().optional(),
});
