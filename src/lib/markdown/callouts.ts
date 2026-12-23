import { defineHastPlugin } from 'satteri';

/**
 * GitHub-style alerts:
 *
 *   > [!TIP] optional title
 *   > body
 *
 * become `<aside class="callout callout-tip">` with a title row.
 */
const KINDS: Record<string, string> = {
  NOTE: 'Note',
  TIP: 'Tip',
  IMPORTANT: 'Important',
  WARNING: 'Warning',
  CAUTION: 'Caution',
};

const MARKER = /^\s*\[!(\w+)\][ \t]*([^\n]*)\n?/;

type Node = { type: string; tagName?: string; value?: string; children?: Node[]; properties?: Record<string, unknown> };

export const callouts = defineHastPlugin({
  name: 'pwnarealm-callouts',
  element: {
    filter: ['blockquote'],
    visit(node) {
      const children = (node as Node).children ?? [];
      const firstPara = children.find((c) => c.type === 'element');
      if (firstPara?.tagName !== 'p') return;
      const firstText = firstPara.children?.[0];
      if (firstText?.type !== 'text' || !firstText.value) return;
      const match = MARKER.exec(firstText.value);
      if (!match) return;
      const kind = match[1].toUpperCase();
      if (!(kind in KINDS)) return;

      const rest = firstText.value.slice(match[0].length);
      const paraChildren = [...(rest ? [{ type: 'text', value: rest }] : []), ...(firstPara.children ?? []).slice(1)];
      // Drop a leading line break left behind by the marker line.
      while (paraChildren[0]?.tagName === 'br' || (paraChildren[0]?.type === 'text' && !paraChildren[0].value?.trim())) {
        paraChildren.shift();
      }
      const body = children.flatMap((c) => {
        if (c !== firstPara) return [c];
        return paraChildren.length ? [{ ...firstPara, children: paraChildren }] : [];
      });

      return {
        type: 'element',
        tagName: 'aside',
        properties: { className: ['callout', `callout-${kind.toLowerCase()}`] },
        children: [
          {
            type: 'element',
            tagName: 'p',
            properties: { className: ['callout-title'] },
            children: [{ type: 'text', value: match[2].trim() || KINDS[kind] }],
          },
          { type: 'element', tagName: 'div', properties: { className: ['callout-body'] }, children: body },
        ],
      } as never;
    },
  },
});
