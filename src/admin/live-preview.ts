/**
 * The article in the editor's preview, repainted block by block. Swapping the whole article on every
 * keystroke empties it for a moment, and the preview loses its place each time; so what did not change
 * stays in the page as it is, with the step its diagrams are on.
 */

/** Neighbours that change together: `key` is their HTML, `nodes` the elements in the page. */
interface Unit {
  key: string;
  nodes: Element[];
}

/** A page of the site as the dev server renders it now, before any script has run on it. */
interface PageSource {
  body: Element;
  /** <main> without the article body: title, dates, number of words, table of contents, links to other pages. */
  frame: Element;
}

/** The only element both article layouts mark for the search index. */
const BODY = '[data-pagefind-body]';
/** Blocks that may take over the code block above them (`code: above`), so the two are only ever replaced together. */
const TAKES_CODE = 'pwn-heap, pwn-memory';
const CODE = '.expressive-code';

function unitsOf(root: ParentNode): Unit[] {
  const units: Unit[] = [];
  for (const element of root.children) {
    const last = units.at(-1);
    if (last && element.matches(TAKES_CODE) && last.nodes[0].matches(CODE)) {
      last.nodes.push(element);
      last.key += element.outerHTML;
    } else units.push({ key: element.outerHTML, nodes: [element] });
  }
  return units;
}

/** The units of `source`, holding the elements the page made of them. Empty when the two do not line up. */
function match(body: Element, source: Element): Unit[] {
  // The lists of tabs are drawn by src/scripts/reader.ts, which also keeps them up to date.
  const live = [...body.children].filter((element) => !element.matches('.tab-list'));
  let at = 0;
  const units = unitsOf(source);
  for (const unit of units) {
    // A code block that was taken over is no longer a child of the article: it goes with its diagram.
    unit.nodes = unit.nodes.flatMap((node) => (live[at]?.localName === node.localName ? live[at++] : []));
    if (!unit.nodes.length) return [];
  }
  return at === live.length ? units : [];
}

export async function readPage(url: string): Promise<PageSource> {
  const res = await fetch(url);
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  const body = doc.querySelector(BODY);
  if (!res.ok || !body) throw new Error(`HTTP ${res.status}`);
  const frame = body.closest('main')!.cloneNode(true) as Element;
  frame.querySelector(BODY)!.replaceChildren();
  return { body, frame };
}

/** Make in the page the changes that lead from `was` to `now`. What scripts did to the rest of it stays. */
function sync(live: Element, was: Element, now: Element) {
  if (live.matches(BODY) || was.isEqualNode(now)) return;
  const alike =
    was.localName === now.localName &&
    was.childNodes.length === now.childNodes.length &&
    live.childNodes.length === now.childNodes.length &&
    [...now.childNodes].every((node, i) => node.nodeName === was.childNodes[i].nodeName && node.nodeName === live.childNodes[i].nodeName);
  // The article body is somewhere below `live`: its parents are never swapped, or it would go with them.
  if (!alike && !live.querySelector(BODY)) return live.replaceWith(now.cloneNode(true));
  for (const { name } of was.attributes) if (!now.hasAttribute(name)) live.removeAttribute(name);
  for (const { name, value } of now.attributes) if (was.getAttribute(name) !== value) live.setAttribute(name, value);
  if (!alike) return syncAround(live, was, now);
  [...now.childNodes].forEach((node, i) => {
    const there = live.childNodes[i];
    if (node.nodeType === Node.ELEMENT_NODE) sync(there as Element, was.childNodes[i] as Element, node as Element);
    else if (node.nodeValue !== was.childNodes[i].nodeValue) there.nodeValue = node.nodeValue;
  });
}

/** `sync` for a parent of the article body that gained or lost a child, such as the cover above it or the contents beside it. */
function syncAround(live: Element, was: Element, now: Element) {
  const [there, then, next] = [live, was, now].map(
    (parent) => [...parent.children].find((child) => child.matches(BODY) || child.querySelector(BODY))!,
  );
  const sides = (parent: Element, child: Element) => {
    const all = [...parent.children];
    return [all.slice(0, all.indexOf(child)), all.slice(all.indexOf(child) + 1)];
  };
  const old = sides(live, there);
  const fresh = sides(now, next);
  old.flat().forEach((element) => element.remove());
  there.before(...fresh[0].map((element) => element.cloneNode(true)));
  there.after(...fresh[1].map((element) => element.cloneNode(true)));
  sync(there, then, next);
}

export class LivePreview {
  readonly #body: Element;
  readonly doc: Document;
  #frame: Element;
  #units: Unit[];

  constructor(doc: Document, source: PageSource) {
    this.doc = doc;
    this.#frame = source.frame;
    this.#body = doc.querySelector(BODY)!;
    this.#units = match(this.#body, source.body);
  }

  title(text: string) {
    const title = this.doc.querySelector('h1');
    if (title && title.textContent !== text) title.textContent = text;
  }

  /** Bring what is around the article to a newer source of the page. */
  around(source: PageSource) {
    sync(this.#body.closest('main')!, this.#frame, source.frame);
    this.#frame = source.frame;
  }

  /** Bring the article to `html`, and leave the reader looking at what they were looking at. */
  paint(html: string) {
    const template = document.createElement('template');
    template.innerHTML = html;
    const old = this.#units;
    const next = unitsOf(template.content);
    let head = 0;
    while (head < old.length && head < next.length && old[head].key === next[head].key) head++;
    let tail = 0;
    while (tail < old.length - head && tail < next.length - head && old.at(-1 - tail)!.key === next.at(-1 - tail)!.key) tail++;
    if (head === old.length && head === next.length) return;

    const before = old.slice(0, head);
    const after = old.slice(old.length - tail);
    const fresh = next.slice(head, next.length - tail);
    const win = this.doc.defaultView!;
    // The last node of a unit is the one that is always a child of the article.
    const kept = [...before, ...after].map((unit) => unit.nodes.at(-1)!);
    // What the reader looks at: the first kept block on screen, or else the one just above the change.
    const anchor = kept.find((node) => {
      const box = node.getBoundingClientRect();
      return box.bottom > 0 && box.top < win.innerHeight;
    }) ?? before.at(-1)?.nodes.at(-1);
    const top = anchor?.getBoundingClientRect().top;
    const y = win.scrollY;

    if (old.length) old.slice(head, old.length - tail).forEach((unit) => unit.nodes.forEach((node) => node.remove()));
    else this.#body.replaceChildren();
    const nodes = fresh.flatMap((unit) => unit.nodes);
    const above = before.at(-1)?.nodes.at(-1);
    if (above) above.after(...nodes);
    else this.#body.prepend(...nodes);
    this.#units = [...before, ...fresh, ...after];

    if (anchor) win.scrollBy({ top: anchor.getBoundingClientRect().top - top!, behavior: 'instant' });
    else win.scrollTo({ top: y, behavior: 'instant' });
  }
}
