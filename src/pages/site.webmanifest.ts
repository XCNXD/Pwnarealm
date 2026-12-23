import { site } from '../site.config';

// Built from settings.json, so the name here follows the one set in /admin/.
export const GET = () =>
  new Response(
    JSON.stringify({
      name: site.title,
      short_name: site.title,
      description: site.description.trim(),
      lang: site.lang,
      start_url: '/',
      display: 'browser',
      // --page-bg of the dark theme, the one a first visit gets (Base.astro).
      background_color: '#100d08',
      theme_color: '#100d08',
      icons: [
        { src: '/favicon.png', sizes: '192x192', type: 'image/png' },
        { src: '/logo.png', sizes: '512x512', type: 'image/png' },
      ],
    }),
    { headers: { 'Content-Type': 'application/manifest+json; charset=utf-8' } },
  );
