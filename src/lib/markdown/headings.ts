import { satteriHeadingIdsPlugin } from '@astrojs/markdown-satteri';
import { defineHastPlugin } from 'satteri';
import { h, type Hast } from '../blocks/shared.ts';

/**
 * Every heading of an article ends in a link to itself, so a reader can pass on the place they
 * are at:
 *
 *   <h2 id="ret2win">ret2win<a class="heading-anchor" href="#ret2win" data-copy-link …><span></span></a></h2>
 *
 * The "#" is drawn by the stylesheet (src/styles/blocks/inline.css) and shows while the heading is
 * hovered or the link has focus. The link holds no text of its own, because the outline beside
 * the article and the heading's id are both made from the heading's text. A click follows it
 * like any link; src/scripts/reader.ts also copies its address.
 */
const hasLinkTo = (node: Hast, href: string): boolean =>
  (node.children ?? []).some((child) => (child.tagName === 'a' && child.properties?.href === href) || hasLinkTo(child, href));

const anchors = defineHastPlugin({
  name: 'pwnarealm-heading-anchors',
  element: {
    filter: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
    visit(node, ctx) {
      const { id, className } = node.properties;
      // No id: nothing to link to. Hidden from sight: the "Footnotes" heading, which is for screen readers.
      if (typeof id !== 'string' || (Array.isArray(className) && className.includes('sr-only'))) return;
      const href = `#${id}`;
      // An author who has linked a heading to itself already needs no second link.
      if (hasLinkTo(node as Hast, href)) return;
      ctx.appendChild(
        node,
        h(
          'a',
          { className: ['heading-anchor'], href, ariaLabel: 'ลิงก์มาที่หัวข้อนี้', dataCopyLink: true },
          // Empty, and still there: a copy button with an element inside keeps its content while it says "copied".
          h('span', { ariaHidden: 'true' }),
        ) as never,
      );
    },
  },
});

/**
 * Astro gives headings their ids only after every plugin of the site has run. Its own plugin for
 * that goes first here, so the ids exist; run a second time by Astro it keeps what it finds.
 */
export const headingAnchors = [satteriHeadingIdsPlugin(), anchors];
