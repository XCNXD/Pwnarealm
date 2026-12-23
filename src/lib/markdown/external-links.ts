import { defineHastPlugin } from 'satteri';

export const externalLinks = defineHastPlugin({
  name: 'pwnarealm-external-links',
  element: {
    filter: ['a'],
    visit(node, ctx) {
      const href = node.properties.href;
      if (typeof href === 'string' && /^https?:\/\//.test(href) && !href.startsWith('https://pwnarealm.com')) {
        ctx.setProperty(node, 'target', '_blank');
        ctx.setProperty(node, 'rel', 'noopener noreferrer');
      }
    },
  },
});
