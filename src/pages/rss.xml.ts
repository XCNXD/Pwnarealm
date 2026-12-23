import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getPosts, getPwnbook, summaryOf } from '../lib/content';
import { site } from '../site.config';

/**
 * Posts, and the lessons that carry a date (those migrated from the old site never recorded one).
 * Items hold the summary, not the article: its HTML has glossary definitions inside the sentences,
 * copy buttons and the feedback a quiz hides until it is answered, and a feed reader shows all of it as text.
 */
export async function GET(context: APIContext) {
  const [posts, sections] = await Promise.all([getPosts(), getPwnbook()]);
  const items = [
    ...posts.map((post) => ({
      title: post.data.title,
      description: summaryOf(post).description,
      pubDate: post.data.date,
      categories: [post.data.category, ...post.data.tags],
      link: `/blog/${post.id}/`,
    })),
    ...sections.flatMap((section) =>
      section.lessons.flatMap((lesson) =>
        lesson.data.date
          ? {
              title: lesson.data.title,
              description: summaryOf(lesson).description,
              pubDate: lesson.data.date,
              categories: ['Pwnbook', section.data.title],
              link: `/pwnbook/${lesson.id}/`,
            }
          : [],
      ),
    ),
  ];
  return rss({
    title: site.title,
    description: site.description,
    site: context.site!,
    customData: `<language>${site.lang}</language>`,
    items: items.sort((a, b) => b.pubDate.valueOf() - a.pubDate.valueOf()),
  });
}
