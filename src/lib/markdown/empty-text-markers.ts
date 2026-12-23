import { definePlugin } from 'astro-expressive-code';

/**
 * A fence like ```asm "" asks Expressive Code to highlight the empty string, and its
 * search loop never advances on one: the process spins until Node runs out of memory.
 * In the editor that state is one keystroke away (typing the closing quote first),
 * so empty search terms are dropped before the text-marker plugin looks for them.
 */
export const dropEmptyTextMarkers = definePlugin({
  name: 'pwnarealm-drop-empty-text-markers',
  hooks: {
    // After every plugin's preprocessMetadata has turned the meta string into props.
    preprocessCode: ({ codeBlock }) => {
      for (const type of ['mark', 'ins', 'del'] as const) {
        const definitions = codeBlock.props[type];
        if (definitions !== undefined) codeBlock.props[type] = [definitions].flat().filter((d) => d !== '');
      }
    },
  },
});
