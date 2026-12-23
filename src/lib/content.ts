import { getCollection, type CollectionEntry } from 'astro:content';
import { excerpt, firstImage } from './summary';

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
  return sections
    .map((section) => ({
      ...section,
      lessons: lessons.filter((l) => sectionOf(l.id) === section.id).sort(byOrder),
    }))
    .filter((s) => s.lessons.length > 0)
    .sort(byOrder);
}

export const sectionOf = (lessonId: string) => lessonId.slice(0, lessonId.lastIndexOf('/'));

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

export function countBy(values: string[]) {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export const slugify = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');

export const formatDate = (d: Date) =>
  d.toLocaleDateString('th-TH-u-ca-gregory', { year: 'numeric', month: 'short', day: 'numeric' });
