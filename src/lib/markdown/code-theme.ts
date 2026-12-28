import type { AstroExpressiveCodeOptions, ExpressiveCodeTheme } from 'astro-expressive-code';
import plugin from 'tailwindcss/plugin';

/**
 * How an ordinary code block looks: a neutral panel inside the site's hairline, and the GitHub
 * syntax colours shared with the teaching blocks.
 *
 * It lives here and not in astro.config.ts because the colours of the words are written into the
 * rendered HTML, and only the files of this folder tell Astro that an entry has to be rendered
 * again (`renderSources` in astro.config.ts).
 */

type Role = 'text' | 'comment' | 'keyword' | 'name' | 'variable' | 'string' | 'number';

/**
 * The GitHub colours a card also needs. On the light panel Expressive Code brings the red of
 * github-light-default to #c7212c for its 5.5:1 minimum. Use the same red in an instruction tile.
 */
const PALETTE: Record<'dark' | 'light', Record<Role, string>> = {
  dark: {
    text: '#e6edf3',
    comment: '#8b949e',
    keyword: '#ff7b72',
    name: '#d2a8ff',
    variable: '#ffa657',
    string: '#a5d6ff',
    number: '#79c0ff',
  },
  light: {
    text: '#1f2328',
    comment: '#59636e',
    keyword: '#c7212c',
    name: '#6639ba',
    variable: '#953800',
    string: '#0a3069',
    number: '#0550ae',
  },
};

/** A transcript or a graph needs these even on a page with no Expressive Code stylesheet. */
export default plugin(({ addBase }) => {
  const tokens = (palette: Record<Role, string>) =>
    Object.fromEntries(Object.entries(palette).map(([role, colour]) => [`--syntax-${role}`, colour]));
  addBase({ ':root': tokens(PALETTE.light), '.dark': tokens(PALETTE.dark) });
});

/** Keep GitHub's full set of scopes, including embedded languages, diff and Markdown. */
export function warmTheme(theme: ExpressiveCodeTheme) {
  const palette = PALETTE[theme.type];
  for (const { scope, settings } of theme.settings) {
    if (settings.foreground === theme.fg) settings.foreground = palette.text;
    if (scope?.includes('comment')) settings.foreground = palette.comment;
  }
  theme.fg = theme.colors['editor.foreground'] = palette.text;
  // Some grammars give a parameter the colour of plain text, or a call no colour at all.
  theme.settings.push(
    { scope: ['variable.parameter', 'variable.parameter.function'], settings: { foreground: palette.variable } },
    { scope: ['meta.function-call.generic'], settings: { foreground: palette.name } },
  );
  return theme;
}

// The CSS and the contrast calculation use the same neutral surface. Only the accent follows the slider.
const SURFACE: [string, string] = ['#0f0f0f', '#fcfcfc'];
const HAIR = 'var(--blk-hair)';
// Mix with the surface rather than stacking translucent marks on top of one another.
const band = (hue: string): [string, string] => [
  `color-mix(in oklab, var(--blk-${hue}) 16%, ${SURFACE[0]})`,
  `color-mix(in oklab, var(--blk-${hue}) 12%, ${SURFACE[1]})`,
];
/** The edge of a marked line and the ground of its label, whose text is black on the dark theme and white on the light. */
const edge = (hue: string): [string, string] => [`var(--blk-${hue})`, `var(--blk-${hue}-ink)`];
const veil = (percent: number) => `color-mix(in oklab, var(--text) ${percent}%, transparent)`;

export const codeStyle: AstroExpressiveCodeOptions['styleOverrides'] = {
  borderRadius: '0.625rem',
  borderWidth: '1px',
  borderColor: HAIR,
  codeBackground: SURFACE,
  codeFontSize: '0.875rem',
  codeFontWeight: '400',
  codeLineHeight: '1.65',
  // The stacks of global.css, which name the Thai face as well.
  codeFontFamily: 'var(--font-mono)',
  uiFontFamily: 'var(--font-sans)',
  gutterBorderColor: 'transparent',
  focusBorder: 'var(--primary)',
  scrollbarThumbColor: veil(20),
  scrollbarThumbHoverColor: veil(40),
  lineNumbers: { foreground: 'var(--syntax-comment)', highlightForeground: 'var(--syntax-text)' },
  frames: {
    // No editor around the code: the file name is a quiet line on the same surface (global.css sets its type).
    frameBoxShadowCssValue: 'none',
    editorActiveTabBackground: 'transparent',
    editorActiveTabForeground: 'var(--syntax-comment)',
    editorActiveTabIndicatorTopColor: 'transparent',
    editorActiveTabIndicatorBottomColor: 'transparent',
    editorTabBarBackground: SURFACE,
    editorTabBarBorderColor: HAIR,
    editorTabBarBorderBottomColor: 'transparent',
    terminalBackground: SURFACE,
    terminalTitlebarBackground: SURFACE,
    terminalTitlebarForeground: 'var(--syntax-comment)',
    terminalTitlebarBorderBottomColor: 'transparent',
    terminalTitlebarDotsOpacity: '0.35',
    inlineButtonForeground: 'var(--text-muted)',
    inlineButtonBorderOpacity: '0',
    tooltipSuccessBackground: 'var(--blk-green)',
    tooltipSuccessForeground: '#000',
  },
  textMarkers: {
    markBackground: band('gold'),
    markBorderColor: edge('gold'),
    insBackground: band('green'),
    insBorderColor: edge('green'),
    insDiffIndicatorColor: 'var(--blk-green-ink)',
    delBackground: band('red'),
    delBorderColor: edge('red'),
    delDiffIndicatorColor: 'var(--blk-red-ink)',
    lineMarkerLabelColor: ['#000', '#fff'],
  },
  collapsibleSections: {
    closedTextColor: 'var(--syntax-comment)',
    closedBackgroundColor: veil(6),
    closedBorderColor: HAIR,
    openBackgroundColorCollapsible: veil(3),
  },
};
