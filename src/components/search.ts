/**
 * The search box of /search/ and of the search dialog: Pagefind's UI, fetched the first time it is needed.
 *
 * Pagefind writes its files into dist/ after the build, so `npm run dev` has none of them.
 * Its own "/" shortcut (`focusOnSlash`) stays off; the shortcuts below open the dialog instead.
 */

interface PagefindUI {
  triggerSearch(term: string): void;
  destroy(): void;
}
type PagefindWindow = Window & { PagefindUI: new (options: Record<string, unknown>) => PagefindUI };

const BUNDLE = '/pagefind/';

// Pagefind ships no Thai strings.
const translations = {
  placeholder: 'ค้นหาบทเรียน บทความ หรือศัพท์',
  clear_search: 'ล้าง',
  load_more: 'ดูผลลัพธ์เพิ่ม',
  search_label: 'ค้นหาในเว็บนี้',
  filters_label: 'ตัวกรอง',
  zero_results: 'ไม่พบ [SEARCH_TERM]',
  one_result: 'พบ [COUNT] หน้าสำหรับ [SEARCH_TERM]',
  many_results: 'พบ [COUNT] หน้าสำหรับ [SEARCH_TERM]',
  searching: 'กำลังค้นหา [SEARCH_TERM]',
};

let script: Promise<unknown> | undefined;
const mounted = new WeakMap<HTMLElement, Promise<PagefindUI | undefined>>();

async function create(host: HTMLElement): Promise<PagefindUI | undefined> {
  // Kept beside the host, not in <head>: the router drops head elements the next page does not have.
  const styles = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `${BUNDLE}pagefind-ui.css` });
  try {
    await Promise.all([
      new Promise((resolve, reject) => {
        styles.onload = resolve;
        styles.onerror = reject;
        host.before(styles);
      }),
      // A full URL keeps the bundler from looking for a file that exists only after the build.
      (script ??= import(/* @vite-ignore */ new URL(`${BUNDLE}pagefind-ui.js`, location.origin).href)),
    ]);
  } catch {
    // Forgotten, so opening it again tries again.
    script = undefined;
    mounted.delete(host);
    styles.remove();
    host.textContent = import.meta.env.DEV
      ? 'ตอน npm run dev ยังไม่มีดัชนีค้นหา ใช้ได้หลัง npm run build แล้ว npm run preview'
      : 'โหลดระบบค้นหาไม่ได้ ลองใหม่อีกครั้ง';
    return undefined;
  }
  host.replaceChildren();
  const ui = new (window as unknown as PagefindWindow).PagefindUI({
    element: host,
    bundlePath: BUNDLE,
    showSubResults: true,
    showImages: false,
    resetStyles: false,
    translations,
  });
  // Pagefind names the form and gives the input a placeholder only.
  host.querySelector('input')!.setAttribute('aria-label', translations.search_label);
  return ui;
}

/** Puts the search box in `host`, once per element. Resolves to nothing where Pagefind's files are missing. */
export function mountSearch(host: HTMLElement): Promise<PagefindUI | undefined> {
  let ui = mounted.get(host);
  if (!ui) mounted.set(host, (ui = create(host)));
  return ui;
}

/** Focuses the search box of /search/ when that is the page, opens the dialog anywhere else. */
async function openSearch() {
  const dialog = document.querySelector<HTMLDialogElement>('#search-dialog')!;
  const page = document.querySelector<HTMLElement>('[data-search-page]');
  if (!page && !dialog.open) dialog.showModal();
  const host = page ?? dialog.querySelector<HTMLElement>('[data-search-host]')!;
  await mountSearch(host);
  host.querySelector('input')?.select();
}

const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.isComposing || event.altKey) return;
  const command = event.ctrlKey || event.metaKey;
  // Ctrl+K by position on the keyboard: on the Thai layout that key types า. The "/" key types ฝ there.
  const palette = command && !event.shiftKey && event.code === 'KeyK';
  const slash =
    !command &&
    (event.key === '/' || (event.code === 'Slash' && event.key === 'ฝ')) &&
    !(event.target instanceof Element && event.target.closest(TYPING));
  if (!palette && !slash) return;
  event.preventDefault();
  void openSearch();
});

// Capturing, so the navbar's link is taken before the router follows it to /search/.
document.addEventListener(
  'click',
  (event) => {
    const target = event.target as Element;
    const dialog = target.closest<HTMLDialogElement>('#search-dialog');
    if (dialog) {
      // A click on the backdrop lands on the dialog itself; a result leads away, maybe only further down this page.
      if (target === dialog || target.closest('a[href]')) dialog.close();
      return;
    }
    if (!target.closest('[data-search-open]')) return;
    // With a modifier the link opens /search/ in a new tab, as any link would.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    void openSearch();
  },
  true,
);

// /search/ gets a new host every time the reader comes back to it; the box of the one left behind is taken down.
let onPage: PagefindUI | undefined;
document.addEventListener('astro:page-load', async () => {
  const host = document.querySelector<HTMLElement>('[data-search-page]');
  if (!host) return;
  const ui = await mountSearch(host);
  // The reader may have moved on while Pagefind was loading.
  if (!host.isConnected) return ui?.destroy();
  onPage = ui;
  const term = new URLSearchParams(location.search).get('q');
  if (term) ui?.triggerSearch(term);
});
document.addEventListener('astro:before-swap', () => {
  onPage?.destroy();
  onPage = undefined;
});
