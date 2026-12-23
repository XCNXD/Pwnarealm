/**
 * What a reader can do inside an article, beyond reading it:
 *
 *   [data-copy="text"]   any such element copies its text when clicked
 *   a[data-copy-link]    the "#" beside a heading copies its own address, and still goes there
 *   <code class="hx">    a hex value shows its decimal, bytes and other readings in a popup
 *   .prose-pwn img       opens large in a dialog, with its caption (click, or Enter on it)
 *   <pwn-tab name="C">   neighbouring ones become one set of tabs
 *   <details>            all open on paper, and close again after printing
 *
 * The article's HTML is replaced as a whole, by the editor's live preview on every keystroke
 * and by page navigation. So nothing here keeps an element it found earlier: events are
 * handled on `document`, and the tabs are a custom element that announces itself.
 */
import { readJson, strings, writeJson } from './storage.ts';

const hit = <T extends Element = HTMLElement>(event: Event, selector: string) =>
  event.target instanceof Element ? event.target.closest<T>(selector) : null;

/** A helper element that lives in <body>: made on first use, and again after a navigation has replaced the body. */
function bodyElement<T extends HTMLElement>(id: string, create: () => T): T {
  const found = document.getElementById(id) as T | null;
  if (found) return found;
  const made = create();
  made.id = id;
  document.body.append(made);
  return made;
}

/* ---------------------------------------------------------------------------
 * Copy buttons
 * ------------------------------------------------------------------------ */

const COPIED_MS = 1500;
/** Puts a button back as it was before its message; kept so a second click starts the time again. */
const restoring = new WeakMap<HTMLElement, () => void>();

function flash(button: HTMLElement, message: string, copied: boolean) {
  restoring.get(button)?.();
  // The message replaces a text label, in a button that keeps its width. A button made of icons keeps
  // them: it is only marked, for its own styles to show.
  const label = button.childElementCount ? undefined : button.textContent;
  if (label !== undefined) {
    button.style.minWidth = `${button.offsetWidth}px`;
    button.textContent = message;
  }
  button.toggleAttribute('data-copied', copied);
  const timer = setTimeout(restore, COPIED_MS);
  function restore() {
    clearTimeout(timer);
    restoring.delete(button);
    button.removeAttribute('data-copied');
    if (label === undefined) return;
    button.textContent = label;
    button.style.minWidth = '';
  }
  restoring.set(button, restore);

  // A screen reader does not notice the label of a focused button changing.
  const status = bodyElement('copy-status', () => {
    const el = document.createElement('div');
    el.className = 'sr-only';
    el.setAttribute('role', 'status');
    return el;
  });
  status.textContent = message;
}

/** The way to copy from before the clipboard API: select the text in a field and ask the browser to copy the selection. */
function copySelected(text: string, button: HTMLElement) {
  const area = document.createElement('textarea');
  area.value = text;
  // Read-only, so a phone does not bring up its keyboard. On screen though unseen: a hidden field cannot be selected.
  area.readOnly = true;
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  // Inside an open dialog nothing outside it can take the focus.
  (button.closest('dialog') ?? document.body).append(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  button.focus({ preventScroll: true });
  return copied;
}

async function copy(button: HTMLElement, text: string) {
  let copied = true;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Refused by the browser (the page is not focused, or has no permission), or there is no
    // clipboard at all: a page opened over plain http on the LAN has none.
    copied = copySelected(text, button);
  }
  flash(button, copied ? 'คัดลอกแล้ว' : 'คัดลอกไม่ได้', copied);
}

/* ---------------------------------------------------------------------------
 * Hex values: the facts are data attributes written by src/lib/markdown/hex.ts
 * ------------------------------------------------------------------------ */

/** Gap in px between the popup and the value, and between the popup and the window's edge. */
const POPUP_GAP = 8;
let explained: HTMLElement | undefined;

function showHex(code: HTMLElement) {
  if (code === explained) return;
  hideHex();
  const popup = bodyElement('hx-pop', () => {
    const el = document.createElement('div');
    el.className = 'hx-pop';
    el.setAttribute('role', 'tooltip');
    return el;
  });
  const { dec = '', width = '', le = '', ascii, signed } = code.dataset;
  const rows = [
    ['ฐานสิบ', dec],
    [`ใน memory ${width} byte`, le],
  ];
  if (ascii !== undefined) rows.push(['เป็นตัวอักษร', `"${ascii}"`]);
  if (signed !== undefined) rows.push([`แบบมีเครื่องหมาย ${Number(width) * 8} bit`, signed]);
  popup.replaceChildren(...rows.flat().map((text) => Object.assign(document.createElement('span'), { textContent: text })));
  popup.hidden = false;

  // Centred above the value; below it when there is no room, and never past the window's edge.
  const at = code.getBoundingClientRect();
  const size = popup.getBoundingClientRect();
  const maxLeft = document.documentElement.clientWidth - size.width - POPUP_GAP;
  const left = Math.max(POPUP_GAP, Math.min(at.left + at.width / 2 - size.width / 2, maxLeft));
  const above = at.top - size.height - POPUP_GAP;
  popup.style.transform = `translate(${Math.round(left)}px, ${Math.round(above >= POPUP_GAP ? above : at.bottom + POPUP_GAP)}px)`;
  code.setAttribute('aria-describedby', popup.id);
  explained = code;
}

function hideHex() {
  if (!explained) return;
  explained.removeAttribute('aria-describedby');
  explained = undefined;
  const popup = document.getElementById('hx-pop');
  if (popup) popup.hidden = true;
}

/* ---------------------------------------------------------------------------
 * Image zoom
 * ------------------------------------------------------------------------ */

/** An image of the article that opens large. One inside a link belongs to the link. */
const ZOOMABLE = '.prose-pwn img:not(a img)';
/** A photo is not blown up beyond this; a drawing (SVG) has no such limit. */
const MAX_UPSCALE = 3;
const VECTOR = /\.svg(?:[?#]|$)|^data:image\/svg/i;
/** The image in the article that the open dialog shows. */
let zoomed: HTMLImageElement | undefined;

/** As large as the room above the caption allows, whatever the image's own size. */
function fitZoom() {
  const dialog = document.querySelector<HTMLDialogElement>('dialog.zoom[open]');
  if (!dialog || !zoomed) return;
  const stage = dialog.querySelector<HTMLElement>('div')!;
  const big = stage.querySelector('img')!;
  // An SVG without a size of its own reports none; the size it has in the article gives its shape.
  const width = zoomed.naturalWidth || zoomed.clientWidth;
  const height = zoomed.naturalHeight || zoomed.clientHeight;
  const limit = VECTOR.test(big.src) ? Infinity : MAX_UPSCALE;
  const scale = Math.min(stage.clientWidth / width, stage.clientHeight / height, limit);
  big.style.width = `${Math.floor(width * scale)}px`;
}

function openZoom(img: HTMLImageElement) {
  const dialog = bodyElement('zoom', () => {
    const el = document.createElement('dialog');
    el.className = 'zoom';
    el.setAttribute('aria-label', 'ภาพขยาย');
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '✕';
    close.setAttribute('aria-label', 'ปิด');
    const stage = document.createElement('div');
    stage.append(document.createElement('img'));
    el.append(close, stage, document.createElement('p'));
    return el;
  });
  const big = dialog.querySelector('img')!;
  big.src = img.currentSrc || img.src;
  big.alt = img.alt;
  const caption = img.closest('figure')?.querySelector('figcaption');
  dialog.querySelector('p')!.replaceChildren(...[...(caption?.childNodes ?? [])].map((node) => node.cloneNode(true)));
  zoomed = img;
  dialog.showModal();
  fitZoom();
}

/** Makes the images under `root` a stop for Tab, so that Enter can open them. */
function reachImages(root: Element) {
  const images = root.matches(ZOOMABLE) ? [root] : root.querySelectorAll(ZOOMABLE);
  for (const img of images) (img as HTMLImageElement).tabIndex = 0;
}

/* ---------------------------------------------------------------------------
 * Tabs
 * ------------------------------------------------------------------------ */

const TAB = '.tab-list > [role="tab"]';
const TAB_STORE = 'pwn-tab';
/** How many chosen names are remembered: enough for every pair (C / Python, bash / PowerShell…) a reader meets. */
const TAB_MEMORY = 20;
let tabIds = 0;
let tabsQueued = false;

/** Names the reader chose, latest first. A tab set opens on the first of them that it has. */
const chosenTabs = () => readJson(TAB_STORE, strings);

function activate(tab: HTMLElement) {
  for (const other of tab.parentElement!.children as HTMLCollectionOf<HTMLElement>) {
    const on = other === tab;
    other.setAttribute('aria-selected', String(on));
    other.tabIndex = on ? 0 : -1;
    // Hidden with display:none, so a diagram inside sees its size change and lays itself out when shown.
    document.getElementById(other.getAttribute('aria-controls')!)!.hidden = !on;
  }
}

/** One tab list above every run of neighbouring <pwn-tab>. Built from scratch: runs change as the author types. */
function buildTabs() {
  for (const list of document.querySelectorAll('.tab-list')) list.remove();
  let list: HTMLElement | undefined;
  for (const panel of document.querySelectorAll<HTMLElement>('pwn-tab')) {
    if (!list || panel.previousElementSibling?.localName !== 'pwn-tab') {
      list = document.createElement('div');
      list.className = 'tab-list';
      list.setAttribute('role', 'tablist');
      panel.before(list);
    }
    panel.id ||= `pwn-tab-${++tabIds}`;
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.id = `${panel.id}-tab`;
    tab.textContent = panel.getAttribute('name');
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
    list.append(tab);
  }
  const chosen = chosenTabs();
  for (const built of document.querySelectorAll('.tab-list')) {
    const tabs = [...built.children] as HTMLElement[];
    const remembered = chosen.map((name) => tabs.find((tab) => tab.textContent === name)).find(Boolean);
    activate(remembered ?? tabs[0]);
  }
}

/** The reader picked a tab: every tab set on the page that has one of that name follows. */
function chooseTab(tab: HTMLElement) {
  const name = tab.textContent ?? '';
  const chosen = [name, ...chosenTabs().filter((other) => other !== name)].slice(0, TAB_MEMORY);
  writeJson(TAB_STORE, chosen);
  const top = tab.getBoundingClientRect().top;
  activate(tab);
  for (const list of document.querySelectorAll('.tab-list')) {
    const same = list !== tab.parentElement && [...list.children].find((other) => other.textContent === name);
    if (same) activate(same as HTMLElement);
  }
  // Tab sets further up changed height with it; the one in use stays where it is on screen.
  scrollBy({ top: tab.getBoundingClientRect().top - top, behavior: 'instant' });
}

function tabKey(event: KeyboardEvent) {
  const tab = hit(event, TAB);
  if (!tab) return;
  const tabs = [...tab.parentElement!.children] as HTMLElement[];
  const at = tabs.indexOf(tab);
  const moves: Record<string, HTMLElement | undefined> = {
    ArrowRight: tabs[(at + 1) % tabs.length],
    ArrowLeft: tabs[(at - 1 + tabs.length) % tabs.length],
    Home: tabs[0],
    End: tabs[tabs.length - 1],
  };
  const next = moves[event.key];
  if (!next) return;
  event.preventDefault();
  next.focus();
  chooseTab(next);
}

class PwnTab extends HTMLElement {
  connectedCallback() {
    this.#changed();
  }
  disconnectedCallback() {
    this.#changed();
  }
  /** A whole article arrives at once; its tabs are built together, after the last one has connected. */
  #changed() {
    if (tabsQueued) return;
    tabsQueued = true;
    queueMicrotask(() => {
      tabsQueued = false;
      buildTabs();
    });
  }
}

/* ------------------------------------------------------------------------ */

if (!customElements.get('pwn-tab')) {
  customElements.define('pwn-tab', PwnTab);

  document.addEventListener('click', (event) => {
    const hex = hit(event, 'code.hx');
    if (hex) showHex(hex);
    else hideHex();

    const copies = hit(event, '[data-copy]');
    const link = hit<HTMLAnchorElement>(event, 'a[data-copy-link]');
    const tab = hit(event, TAB);
    const dialog = hit<HTMLDialogElement>(event, 'dialog.zoom');
    const img = hit<HTMLImageElement>(event, ZOOMABLE);
    if (copies) copy(copies, copies.dataset.copy ?? '');
    // Not prevented: the address bar should show the heading the link was copied for.
    else if (link) copy(link, link.href);
    else if (tab) chooseTab(tab);
    // Anywhere in the open dialog closes it, the image and the dark around it included.
    else if (dialog) dialog.close();
    else if (img) openZoom(img);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hideHex();
    tabKey(event);
    const img = event.key === 'Enter' || event.key === ' ' ? hit<HTMLImageElement>(event, ZOOMABLE) : null;
    if (!img) return;
    // Space would scroll the page.
    event.preventDefault();
    openZoom(img);
  });
  // Images arrive with the page, with every navigation and with each render of the editor's preview.
  reachImages(document.documentElement);
  new MutationObserver((records) => {
    for (const { addedNodes } of records) for (const node of addedNodes) if (node instanceof Element) reachImages(node);
  }).observe(document.documentElement, { childList: true, subtree: true });

  // Paper cannot open a folded part, so everything prints unfolded. `unfolded` puts back what printing opened.
  let unfolded: HTMLDetailsElement[] = [];
  addEventListener('beforeprint', () => {
    unfolded = [...document.querySelectorAll<HTMLDetailsElement>('.prose-pwn details:not([open])')];
    for (const details of unfolded) details.open = true;
  });
  addEventListener('afterprint', () => {
    for (const details of unfolded) details.open = false;
    unfolded = [];
  });

  document.addEventListener('mouseover', (event) => {
    const hex = hit(event, 'code.hx');
    if (hex) showHex(hex);
    // The preview replaced the article while the popup was up.
    else if (explained && !explained.isConnected) hideHex();
  });
  document.addEventListener('mouseout', (event) => {
    if (hit(event, 'code.hx') && document.activeElement !== explained) hideHex();
  });
  document.addEventListener('focusin', (event) => {
    const hex = hit(event, 'code.hx');
    if (hex) showHex(hex);
  });
  document.addEventListener('focusout', (event) => {
    if (hit(event, 'code.hx')) hideHex();
  });
  // Capturing: a value inside a table that scrolls sideways moves away from its popup too.
  document.addEventListener('scroll', hideHex, { capture: true, passive: true });
  addEventListener('resize', fitZoom);
}
