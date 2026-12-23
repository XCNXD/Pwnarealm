import { defineHastPlugin } from 'satteri';

/**
 * An image on its own line with a title becomes a captioned figure:
 *
 *   ![alt](/images/stack.png "Stack หลัง overflow, `rbp` ถูกทับแล้ว")
 *
 * Backticks in the caption render as inline code. The title no longer shows as a tooltip.
 */
type Node = { type: string; tagName?: string; value?: string; children?: Node[]; properties?: Record<string, unknown> };

const element = (tagName: string, children: Node[]): Node => ({ type: 'element', tagName, properties: {}, children });
const text = (value: string): Node => ({ type: 'text', value });

function caption(title: string): Node[] {
  const parts = title.split('`');
  // An odd backtick stays literal rather than swallowing the rest of the caption.
  if (parts.length % 2 === 0) return [text(title)];
  return parts.flatMap((part, i) => (part ? [i % 2 ? element('code', [text(part)]) : text(part)] : []));
}

export const figures = defineHastPlugin({
  name: 'pwnarealm-figures',
  element: {
    filter: ['p'],
    visit(node) {
      const content = ((node as Node).children ?? []).filter((c) => c.type !== 'text' || c.value?.trim());
      if (content.length !== 1) return;
      // The image may be wrapped in a link: [![alt](src "caption")](href)
      const [only] = content;
      const img = only.tagName === 'a' && only.children?.length === 1 ? only.children[0] : only;
      if (img.tagName !== 'img') return;
      const { title, ...properties } = img.properties ?? {};
      if (typeof title !== 'string' || !title.trim()) return;

      const bare = { ...img, properties };
      return element('figure', [
        only === img ? bare : { ...only, children: [bare] },
        element('figcaption', caption(title.trim())),
      ]) as never;
    },
  },
});
