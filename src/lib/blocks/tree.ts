import { BlockError, card, h, inline, scrollable, takeColor } from './shared.ts';
import type { Hast, Meta } from './shared.ts';

/**
 * ```tree: a directory listing as a real nested list with folders that fold.
 *
 *   ```tree title="โฟลเดอร์งาน"
 *   ~/pwnable/
 *   ├── C/            # พื้นฐาน
 *   │   └── pointer.c
 *   └── exploit.py    # ไฟล์ที่เราเขียน #gold
 *   ```
 *
 * Reads what `tree` prints (box drawing, or `|--`, `+--`, `` `-- `` in ASCII) and plain indentation
 * with an optional `- ` bullet. A name that ends in `/` or has entries under it is a folder.
 * ` # text` is a comment, a trailing `#gold` colours the name.
 */

interface Entry {
  name: string;
  note: string;
  color?: string;
  children: Entry[];
}

// Guides (`│`, or `|` that is not the start of `|--`), then the branch, then a list bullet, then the name.
const LINE = /^((?:[ \t│┃]|\|(?![-─]))*)([├└╰┣┗+`\\|][─━-]+[ \t]?)?(?:[-*] )?(.*)$/;
// One whitespace before the #, not a run: the name is trimmed anyway, and a run would be retried at every column.
const COMMENT = /^(.*?)(?:^|\s)#(?:\s+(.*))?$/;
/** The line `tree` ends with: "3 directories, 5 files". */
const COUNT = /^\d+ director(?:y|ies)(?:, \d+ files?)?$/;

const FOLDER = ['M1.5 4a1 1 0 0 1 1-1h3.3l1.4 1.5h6.3a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z'];
const FILE = ['M4 1.5h5L12.5 5v9a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5V2a.5.5 0 0 1 .5-.5z', 'M9 1.5V5h3.5'];

function parse(source: string): { roots: Entry[]; count?: string } {
  const roots: Entry[] = [];
  let count: string | undefined;
  // The entries a new line can still go under, each with the column its name hangs from.
  const open: { column: number; entry: Entry }[] = [];
  // GNU `tree` pads its `│` guides with no-break spaces, which would otherwise count as part of a name.
  for (const [index, raw] of source.replaceAll('\u00a0', ' ').split(/\r?\n/).entries()) {
    if (COUNT.test(raw.trim())) {
      count = raw.trim();
      continue;
    }
    const [, guides, branch, rest] = LINE.exec(raw)!;
    const { text, color } = takeColor(rest);
    const comment = COMMENT.exec(text);
    const name = (comment ? comment[1] : text).trim();
    const note = comment?.[2]?.trim() ?? '';
    if (!name && note) throw new BlockError(index + 1, 'บรรทัดนี้มีแต่ comment ใส่ชื่อไฟล์ไว้หน้า # ด้วย');
    if (!name) continue;

    // Depth comes from where the line starts, not from counting guides: hand-drawn trees indent
    // by three or four columns as they please. A branch hangs one level under a name in its column.
    const column = guides.replaceAll('\t', '    ').length + (branch ? 1 : 0);
    while (open.length && open.at(-1)!.column >= column) open.pop();
    const entry: Entry = { name, note, color, children: [] };
    (open.at(-1)?.entry.children ?? roots).push(entry);
    open.push({ column, entry });
  }
  return { roots, count };
}

function item(entry: Entry): Hast {
  const folder = entry.children.length > 0 || entry.name.endsWith('/');
  const row = { className: ['tr-row'], ...(entry.color && { dataColor: entry.color }) };
  const label = [
    h('svg', { className: ['tr-icon'], viewBox: '0 0 16 16', ariaHidden: 'true' }, (folder ? FOLDER : FILE).map((d) => h('path', { d }))),
    h('span', { className: ['tr-name'] }, entry.name),
    // The row spaces its parts with a CSS gap; this space is for a screen reader or a copied line.
    entry.note && [' ', h('span', { className: ['tr-note'] }, inline(entry.note))],
  ].flat();
  return h(
    'li',
    { className: [folder ? 'tr-dir' : 'tr-file'] },
    // A folder with nothing listed under it has nothing to fold.
    entry.children.length
      ? h('details', { open: true }, h('summary', row, label), h('ul', {}, entry.children.map(item)))
      : h('div', row, label),
  );
}

export function render(source: string, meta: Meta): Hast {
  const { roots, count } = parse(source);
  if (!roots.length) throw new BlockError(0, 'ยังไม่มีไฟล์ เขียนชื่อไฟล์บรรทัดละชื่อ แล้วเยื้องหรือใช้ ├── เพื่อบอกว่าอยู่ใน folder ไหน');
  return card(
    { kind: 'tree', title: meta.title ?? 'โครงสร้างไฟล์' },
    h('div', { className: ['tr-tree'], ...scrollable('รายการไฟล์') }, h('ul', {}, roots.map(item)), count && h('p', { className: ['tr-count'] }, count)),
  );
}
