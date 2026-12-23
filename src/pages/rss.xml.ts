import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getPosts, summaryOf } from '../lib/content';
import { site } from '../site.config';

export async function GET(context: APIContext) {
  const posts = await getPosts();
  return rss({
    title: site.title,
    description: site.description,
    site: context.site!,
    items: posts.map((p) => ({
      title: p.data.title,
      description: summaryOf(p).description,
      pubDate: p.data.date,
      categories: [p.data.category, ...p.data.tags],
      link: `/blog/${p.id}/`,
    })),
  });
}
