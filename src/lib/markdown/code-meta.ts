import { definePlugin } from 'astro-expressive-code';

/** Keys under which Expressive Code reads line and text markers; '' is a bare `{2}` or `"text"`. */
const MARKERS = ['', 'mark', 'ins', 'del', 'add', 'rem'];
const FRAMES = ['code', 'terminal', 'none', 'auto'];

/** `0-2, 5` -> `5`: the parts of a line range without a line number below 1. */
function linesFromOne(range: string) {
  return range
    .split(',')
    .filter((part) => {
      const numbers = /^\s*(-?\d+)\s*(?:(?:-|\.{2,3}|‥|…)\s*(-?\d+))?\s*$/.exec(part);
      return !numbers || (Number(numbers[1]) >= 1 && Number(numbers[2] ?? 1) >= 1);
    })
    .join(',');
}

/**
 * Three things in the text after ``` make Expressive Code fail the whole page instead of
 * ignoring them, and in the editor each is one keystroke away:
 *
 *   {0}  ins={0-2}     a line number below 1: the marker plugin throws
 *   ""   ins=""        an empty search term: its search loop never advances, until Node runs out of memory
 *   frame="ter"        an unknown frame, as while typing `terminal`: the frame plugin throws
 *
 * They are taken out of the meta string before any plugin reads it, so the block renders as if
 * they had not been written, the same way Expressive Code itself treats `{99}` on a short block.
 */
export const dropBrokenCodeMeta = definePlugin({
  name: 'pwnarealm-drop-broken-code-meta',
  hooks: {
    preprocessLanguage: ({ codeBlock }) => {
      let meta = codeBlock.meta;
      // Last option first, so the positions of the earlier ones stay valid.
      for (const option of codeBlock.metaOptions.list().sort((a, b) => b.index - a.index)) {
        const key = option.key ?? '';
        let fixed: string | undefined;
        if (MARKERS.includes(key.toLowerCase())) {
          if (option.kind === 'string' && option.value === '') fixed = '';
          if (option.kind === 'range') {
            const label = /^\s*(["']).+?\1:\s*/.exec(option.value)?.[0] ?? '';
            const lines = linesFromOne(option.value.slice(label.length));
            if (label + lines !== option.value) fixed = `${key && `${key}=`}{${label}${lines}}`;
          }
        }
        if (key.toLowerCase() === 'frame' && option.kind === 'string' && !FRAMES.includes(option.value)) fixed = '';
        if (fixed !== undefined) meta = `${meta.slice(0, option.index)} ${fixed} ${meta.slice(option.index + option.raw.length)}`;
      }
      if (meta !== codeBlock.meta) codeBlock.meta = meta;
    },
  },
});
