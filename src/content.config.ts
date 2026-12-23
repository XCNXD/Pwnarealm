import { defineCollection } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { glossarySchema, lessonSchema, postSchema, sectionSchema } from './lib/schemas.ts';

// Entry ids are the file path without `.md`, unchanged, so the editor and the
// site agree on URLs: src/content/pwnbook/userland/stack/ret2win.md -> /pwnbook/userland/stack/ret2win/
const pathId = ({ entry }: { entry: string }) => entry.replace(/\.md$/, '');

const pwnbook = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/pwnbook', generateId: pathId }),
  schema: lessonSchema,
});

const sections = defineCollection({
  loader: file('./src/content/sections.yaml'),
  schema: sectionSchema,
});

const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts', generateId: pathId }),
  schema: postSchema,
});

const glossary = defineCollection({
  loader: file('./src/content/glossary.yaml'),
  schema: glossarySchema,
});

export const collections = { pwnbook, sections, posts, glossary };
