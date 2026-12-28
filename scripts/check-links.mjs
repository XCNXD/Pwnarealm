// Fails when a built page points at something the build does not have: a page, a file, an image
// or an #anchor. Run after `npm run build`: node scripts/check-links.mjs [folder, default dist]
// No dependencies: tags are read with regular expressions, which is enough for the HTML Astro writes.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const root = process.argv[2] ?? 'dist';
if (!existsSync(root)) {
  console.error(`ไม่พบโฟลเดอร์ ${root} รัน npm run build ก่อน`);
  process.exit(1);
}

/** Every file of the build as a URL path: /pwnbook/index.html */
const files = new Set(
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `/${relative(root, join(entry.parentPath, entry.name)).split(sep).join('/')}`),
);

// A quoted value may hold `>` (the copy button of a code block carries the code), so a tag ends at the first `>` outside quotes.
const ATTRS = String.raw`(?:"[^"]*"|'[^']*'|[^'">])*`;
// Comments and the text of <script> and <style> are skipped: they may hold what looks like tags.
const TAG = new RegExp(String.raw`<!--[\s\S]*?-->|<(script|style)\b(${ATTRS})>[\s\S]*?</\1\s*>|<([a-zA-Z][^\s/>]*)(${ATTRS})>`, 'g');
const ATTR = /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text) =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex, dec, name) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : (ENTITIES[name] ?? whole),
  );

/** Attributes that hold one URL, by tag. `srcset` holds several and is read apart. */
const URL_ATTRS = {
  a: ['href'],
  area: ['href'],
  link: ['href'],
  img: ['src'],
  source: ['src'],
  script: ['src'],
  iframe: ['src'],
  audio: ['src'],
  video: ['src', 'poster'],
  track: ['src'],
};

// The browser draws the steps of a diagram from its text: a memory diagram keeps it in its <pre>
// (src/lib/blocks/memory.ts), a heap in `data-source` (src/lib/blocks/heap.ts).
const DIAGRAM = new RegExp(String.raw`<pwn-memory\b${ATTRS}>\s*<pre\b${ATTRS}>([\s\S]*?)</pre>|<pwn-heap\b[^>]*?\sdata-source="([^"]*)"`, 'g');

/**
 * The diagrams of a page that links can play: id -> its last step. `[text](#bof:3)` is such a link
 * (linkedStep in src/scripts/memory-viz.ts and heap.ts); no element has that id. A diagram starts at
 * step 0, each `---` line adds one, and its `id:` line comes before the first of them.
 */
function diagramsOf(html) {
  const diagrams = new Map();
  for (const [, memory, heap] of html.matchAll(DIAGRAM)) {
    const lines = decode(memory ?? heap).split(/\r?\n/).map((line) => line.trim());
    const steps = lines.filter((line) => /^-{3,}/.test(line)).length;
    const header = lines.slice(0, steps > 0 ? lines.findIndex((line) => /^-{3,}/.test(line)) : undefined);
    const id = header.map((line) => /^id:\s*([a-z][\w-]*)$/i.exec(line)?.[1]).find(Boolean);
    if (id) diagrams.set(id, steps);
  }
  return diagrams;
}
const STEP_LINK = /^([a-z][\w-]*):(\d+)$/i;

/** What one page offers (ids, diagrams) and asks for (refs). */
function read(html) {
  const ids = new Set();
  const refs = [];
  let canonical;
  for (const [, raw, rawAttrs, tag, tagAttrs] of html.matchAll(TAG)) {
    const name = (raw ?? tag)?.toLowerCase();
    if (!name) continue;
    const attrs = new Map();
    for (const [, key, double, single, bare] of (rawAttrs ?? tagAttrs).matchAll(ATTR)) {
      attrs.set(key.toLowerCase(), decode(double ?? single ?? bare ?? ''));
    }
    if (attrs.has('id')) ids.add(attrs.get('id'));
    if (name === 'a' && attrs.has('name')) ids.add(attrs.get('name'));
    for (const key of URL_ATTRS[name] ?? []) if (attrs.has(key)) refs.push(attrs.get(key));
    for (const candidate of attrs.get('srcset')?.split(',') ?? []) refs.push(candidate.trim().split(/\s+/)[0]);
    if (name === 'link' && attrs.get('rel') === 'canonical') canonical = attrs.get('href');
  }
  return { ids, refs, canonical, diagrams: diagramsOf(html) };
}

const pages = new Map();
for (const file of files) {
  if (file.endsWith('.html')) pages.set(file, read(readFileSync(join(root, file), 'utf8')));
}

// The site's own address, as its canonical links spell it: such a link is checked like a path.
const own = new Set();
for (const { canonical } of pages.values()) {
  if (canonical && URL.canParse(canonical)) own.add(new URL(canonical).origin);
}

/** Cloudflare's redirect list (public/_redirects): `/from /to 301`; `/from/*` covers everything below, which `:splat` in the target stands for. */
const redirects = existsSync(join(root, '_redirects'))
  ? readFileSync(join(root, '_redirects'), 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim().split(/\s+/))
      .filter(([from, to]) => from && !from.startsWith('#') && to)
  : [];
function redirected(path) {
  for (const [from, to] of redirects) {
    if (from === path) return to;
    if (from.endsWith('/*') && path.startsWith(from.slice(0, -1))) return to.replace(':splat', path.slice(from.length - 1));
  }
}

/** The file a URL path is served from, the way the host does it: /a/ is /a/index.html, and /a is sent on to /a/. */
function fileOf(path, hops = 0) {
  for (const candidate of [path, `${path.replace(/\/$/, '')}/index.html`, `${path}.html`]) {
    if (files.has(candidate)) return candidate;
  }
  const target = hops < 5 && redirected(path);
  // A redirect to another site is taken as it is.
  return target ? (target.startsWith('/') ? fileOf(target.split('#')[0], hops + 1) : 'external') : undefined;
}

const HERE = 'http://check.invalid';
const broken = [];
for (const [file, { refs }] of pages) {
  // /a/index.html is the page /a/; a relative link is resolved from there.
  const page = file.replace(/index\.html$/, '');
  for (const ref of new Set(refs)) {
    const url = URL.canParse(ref, HERE + encodeURI(page)) && new URL(ref, HERE + encodeURI(page));
    if (!url) {
      broken.push([file, ref, 'อ่านเป็น URL ไม่ได้']);
      continue;
    }
    if (url.origin !== HERE && !own.has(url.origin)) continue;
    let path, anchor;
    try {
      path = decodeURIComponent(url.pathname);
      anchor = decodeURIComponent(url.hash.slice(1));
    } catch {
      broken.push([file, ref, 'เข้ารหัส % ผิด']);
      continue;
    }
    const target = fileOf(path);
    if (!target) {
      broken.push([file, ref, 'ไม่มีหน้าหรือไฟล์นี้']);
      continue;
    }
    // "#top" needs no element, and a text fragment (#:~:text=) is not an id.
    if (!anchor || anchor === 'top' || anchor.startsWith(':~:') || !pages.has(target)) continue;
    const { ids, diagrams } = pages.get(target);
    if (ids.has(anchor)) continue;
    const [, diagram, step] = STEP_LINK.exec(anchor) ?? [];
    if (!diagram) broken.push([file, ref, `ไม่มี id "${anchor}" ในหน้าปลายทาง`]);
    else if (!diagrams.has(diagram)) broken.push([file, ref, `ไม่มีภาพ memory หรือ heap ที่มี id: ${diagram} ในหน้าปลายทาง`]);
    else if (Number(step) > diagrams.get(diagram)) {
      broken.push([file, ref, `diagram "${diagram}" มีแค่ขั้น 0 ถึง ${diagrams.get(diagram)}`]);
    }
  }
}

if (broken.length > 0) {
  for (const [file, ref, why] of broken) console.error(`${file}: ${ref} (${why})`);
  console.error(`\nลิงก์เสีย ${broken.length} จุด`);
  process.exit(1);
}
console.log(`ตรวจ ${pages.size} หน้า ไม่พบลิงก์เสีย`);
