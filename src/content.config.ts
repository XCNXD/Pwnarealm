import { defineCollection } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { z } from 'astro/zod';

// Entry ids are the file path without `.md`, unchanged, so the editor and the
// site agree on URLs: src/content/pwnbook/userland/stack/ret2win.md -> /pwnbook/userland/stack/ret2win/
const pathId = ({ entry }: { entry: string }) => entry.replace(/\.md$/, '');

const credit = z
  .object({
    title: z.string(),
    url: z.url(),
    author: z.string().optional(),
  })
  .optional();

const download = z.object({ name: z.string(), url: z.string() });

/** Pwnbook lessons, Pawnyable style: ordered lessons grouped by folder (section). */
const pwnbook = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/pwnbook', generateId: pathId }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    order: z.number().default(0),
    cover: z.string().optional(),
    draft: z.boolean().default(false),
    updated: z.coerce.date().optional(),
    downloads: z.array(download).default([]),
    credit,
  }),
});

/** Pwnbook sections; `id` is the folder path under src/content/pwnbook. */
const sections = defineCollection({
  loader: file('./src/content/sections.yaml'),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    order: z.number().default(0),
  }),
});

/** Blog: articles, writeups, notes. */
const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts', generateId: pathId }),
  schema: z.object({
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
    credit,
  }),
});

export const collections = { pwnbook, sections, posts };
