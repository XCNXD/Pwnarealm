import { getCollection, type CollectionEntry } from 'astro:content';
import { challengeId } from './blocks/challenge.ts';
import { quizId } from './blocks/quiz.ts';
import { excerpt, firstImage } from './summary';
import { site } from '../site.config';

export type Post = CollectionEntry<'posts'>;
export type Lesson = CollectionEntry<'pwnbook'>;
export type Section = CollectionEntry<'sections'> & { lessons: Lesson[] };

// Drafts are visible while writing (`npm run dev`) and never ship in a build.
const published = ({ data }: { data: { draft: boolean } }) => import.meta.env.DEV || !data.draft;

export async function getPosts(): Promise<Post[]> {
  const posts = await getCollection('posts', published);
  // Hand-ordered posts keep their dragged position; anything newer and unordered goes above them by date.
  return posts.sort(
    (a, b) =>
      (a.data.order ?? -Infinity) - (b.data.order ?? -Infinity) || b.data.date.valueOf() - a.data.date.valueOf(),
  );
}

/** Sections in order, each with its lessons in order. Sections with no lessons are dropped. */
export async function getPwnbook(): Promise<Section[]> {
  const [sections, lessons] = await Promise.all([getCollection('sections'), getCollection('pwnbook', published)]);
  const byOrder = (a: { data: { order: number } }, b: { data: { order: number } }) => a.data.order - b.data.order;
  // A lesson in a folder no section lists gets no page; the editor shows it, a build must not ship without it.
  if (!import.meta.env.DEV) {
    const listed = new Set(sections.map((s) => s.id));
    const orphans = lessons.filter((l) => !listed.has(sectionOf(l.id)));
    if (orphans.length > 0) {
      throw new Error(
        `บทเรียนอยู่ในโฟลเดอร์ที่ไม่มีใน src/content/sections.yaml: ${orphans.map((l) => `${l.id}.md`).join(', ')}`,
      );
    }
  }
  return sections
    .map((section) => ({
      ...section,
      lessons: lessons.filter((l) => sectionOf(l.id) === section.id).sort(byOrder),
    }))
    .filter((s) => s.lessons.length > 0)
    .sort(byOrder);
}

export interface Author {
  name: string;
  /** Where the name links to; a guest without a page of their own has none. */
  url?: string;
  /** Someone other than the owner of the site, named in the page's frontmatter. */
  guest: boolean;
}

/** Who wrote a post or lesson: its `author`, or the owner of the site. */
export function authorOf(entry: Post | Lesson): Author {
  const { author } = entry.data;
  return author ? { ...author, guest: true } : { name: site.author.name, url: '/about/', guest: false };
}

/** The folder a lesson is in; '' for a file at the root of src/content/pwnbook. */
export const sectionOf = (lessonId: string) => lessonId.slice(0, Math.max(0, lessonId.lastIndexOf('/')));

// A fence opens with ``` or ~~~ (a ``` info string holds no backtick), maybe inside `>` quotes.
const FENCE = /^((?:[ \t]*>)*)[ \t]*(?:(`{3,})([^`]*)|(~{3,})(.*))$/;

interface OpenFence {
  marker: string;
  /** Strips the `>` of the callouts the fence is in from each of its lines. */
  quote: RegExp;
  lang: string;
  lines: string[];
}

/**
 * Ids of the blocks a reader can solve, in order: every ```quiz and each ```challenge with a flag.
 * A block shown inside a longer fence (````md around ```quiz) is an example, not an exercise.
 */
export function exercises(body: string): string[] {
  const ids: string[] = [];
  let open: OpenFence | undefined;
  const close = ({ lang, lines }: OpenFence) => {
    const id = lang === 'quiz' ? quizId(lines.join('\n')) : lang === 'challenge' && challengeId(lines.join('\n'));
    if (id) ids.push(id);
  };
  for (const raw of body.split(/\r?\n/)) {
    if (!open) {
      const fence = FENCE.exec(raw);
      if (!fence) continue;
      const depth = fence[1].split('>').length - 1;
      open = {
        marker: fence[2] ?? fence[4],
        quote: new RegExp(`^(?:[ \\t]*>){0,${depth}}`),
        lang: (fence[3] ?? fence[5]).trim().split(/[\s{]/)[0].toLowerCase(),
        lines: [],
      };
      continue;
    }
    const line = raw.replace(open.quote, '');
    const end = line.trim();
    if (end.length >= open.marker.length && end === open.marker[0].repeat(end.length)) {
      close(open);
      open = undefined;
    } else {
      open.lines.push(line);
    }
  }
  // A fence left open runs to the end of the file, and is rendered that way.
  if (open) close(open);
  return ids;
}

const exerciseCache = new WeakMap<Lesson, string[]>();

/** `exercises` of a lesson. Every page lists every lesson, so each body is scanned once per build. */
export function exercisesOf(lesson: Lesson): string[] {
  let ids = exerciseCache.get(lesson);
  if (!ids) exerciseCache.set(lesson, (ids = exercises(lesson.body ?? '')));
  return ids;
}

/** What cards, search engines and link previews show: frontmatter first, the article body fills the gaps. */
export function summaryOf(entry: Post | Lesson) {
  const body = entry.body ?? '';
  return {
    description: entry.data.description?.trim() || excerpt(body) || undefined,
    image: entry.data.cover || firstImage(body),
  };
}

/** Reading time for mixed Thai/English text: Thai has no word spaces, so count characters. */
export function readingStats(body = '') {
  const text = body.replace(/```[\s\S]*?```/g, ' ').replace(/[#>*_`\[\]()!-]/g, ' ');
  const thaiChars = (text.match(/[\u0E00-\u0E7F]/g) ?? []).length;
  const latinWords = (text.replace(/[\u0E00-\u0E7F]/g, ' ').match(/\S+/g) ?? []).length;
  const words = latinWords + Math.round(thaiChars / 5);
  return { words, minutes: Math.max(1, Math.round(words / 220)) };
}

/**
 * The URL segment of a tag or category. Marks (`\p{M}`) stay: Thai vowels and tones are marks, and
 * without them กิน and กัน are one word. `+` and `#` are spelled out so C, C++ and C# stay apart.
 */
export const slugify = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/\+/g, ' plus ')
    .replace(/#/g, ' sharp ')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');

export interface Term {
  slug: string;
  /** The spelling most posts use. */
  name: string;
  posts: Post[];
}

/**
 * Tags or categories with their posts, most used first: one per slug, so spellings that share a
 * URL (ROP, rop) share a page instead of fighting over it.
 */
export function terms(posts: Post[], names: (post: Post) => string[]): Term[] {
  const bySlug = new Map<string, { posts: Post[]; spellings: Map<string, number> }>();
  for (const post of posts) {
    for (const name of new Set(names(post))) {
      const slug = slugify(name);
      if (!slug) {
        // No letter or digit to build a URL from. A draft may be half typed; a build would link to /tags//.
        if (import.meta.env.DEV) continue;
        throw new Error(`"${name}" ใน ${post.filePath} ใช้เป็น URL ไม่ได้ ต้องมีตัวอักษรหรือตัวเลขอย่างน้อยหนึ่งตัว`);
      }
      const term = bySlug.get(slug) ?? { posts: [], spellings: new Map<string, number>() };
      bySlug.set(slug, term);
      if (!term.posts.includes(post)) term.posts.push(post);
      term.spellings.set(name, (term.spellings.get(name) ?? 0) + 1);
    }
  }
  return [...bySlug]
    .map(([slug, { posts, spellings }]) => ({
      slug,
      name: [...spellings].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
      posts,
    }))
    .sort((a, b) => b.posts.length - a.posts.length || a.name.localeCompare(b.name));
}

export const tagsOf = (posts: Post[]) => terms(posts, (p) => p.data.tags);
export const categoriesOf = (posts: Post[]) => terms(posts, (p) => [p.data.category]);

// Frontmatter dates are UTC midnights. Everything below reads them in UTC, so the day shown does
// not depend on where the build runs.

/** YYYY-MM-DD, for `<time datetime>`. */
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export const formatDate = (d: Date) =>
  d.toLocaleDateString('th-TH-u-ca-gregory', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** DD/MM, for lists already grouped by year. */
export const dayMonth = (d: Date) =>
  d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
