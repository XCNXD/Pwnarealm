import { BlockError, card, h, own, type Hast, type Meta } from './shared.ts';

/**
 * Protections of a binary as badges. Written by hand:
 *
 *   canary=off nx=on pie=off relro=partial aslr=on fortify=off cet=off
 *
 * or pasted as the tool printed it: pwntools `checksec`, `pwn checksec`, pwndbg, gef, and the
 * table or the lines of checksec.sh. Lines that say nothing about a protection are ignored.
 * `aslr` also takes the kernel's own setting, /proc/sys/kernel/randomize_va_space: 0, 1 or 2.
 *
 * A ```checksec fence draws a card with one line per protection: what it stops and what still
 * works. `checksec: …` as a paragraph and inside a challenge shows the badges alone.
 */

/** safe: the protection is in the attacker's way. weak: it is not. partial: somewhere between. */
type Level = 'safe' | 'partial' | 'weak';

interface Protection {
  /** A key of KINDS. */
  id: string;
  level: Level;
  /** What the tool printed in parentheses, such as the load address of a binary without PIE. */
  detail?: string;
}

interface Kind {
  name: string;
  /** What it is, for the tooltip. */
  what: string;
  /** The level when the tool says yes and when it says no. For RWX segments "yes" is the bad news. */
  yes: Level;
  no: Level;
  /** Per level it can be at: the word on the badge, and what that means for an exploit. */
  states: Partial<Record<Level, [word: string, line: string]>>;
}

const KINDS: Record<string, Kind> = {
  relro: {
    name: 'RELRO',
    what: 'ทำให้ GOT และตารางของ linker เขียนไม่ได้หลังโปรแกรมเริ่ม',
    yes: 'safe',
    no: 'weak',
    states: {
      safe: ['Full', 'GOT เขียนไม่ได้แล้ว GOT overwrite ใช้ไม่ได้ ต้องหาเป้าอื่น เช่น return address'],
      partial: ['Partial', 'GOT ของฟังก์ชันยังเขียนได้ ใช้ GOT overwrite ได้'],
      weak: ['ปิด', 'GOT และตารางของ linker เขียนได้ทั้งหมด GOT overwrite ทำได้ง่าย'],
    },
  },
  canary: {
    name: 'Canary',
    what: 'ค่าสุ่มที่วางคั่นระหว่างตัวแปรบน stack กับ saved rbp และ return address แล้วตรวจก่อนฟังก์ชัน return',
    yes: 'safe',
    no: 'weak',
    states: {
      safe: ['เปิด', 'เขียนเกิน buffer ไปทับ canary แล้วโปรแกรมจะหยุดตอนฟังก์ชันกำลังจะ return ยังไปต่อได้ถ้า leak ค่า canary ออกมาก่อน'],
      weak: ['ปิด', 'ไม่มีค่าคั่น เขียนเกิน buffer ไปทับ return address ได้เลย'],
    },
  },
  nx: {
    name: 'NX',
    what: 'หน่วยความจำที่เขียนได้ เช่น stack และ heap จะรันเป็นโค้ดไม่ได้',
    yes: 'safe',
    no: 'weak',
    states: {
      safe: ['เปิด', 'shellcode บน stack รันไม่ได้ ยังใช้ ret2win, ret2libc และ ROP ได้ เพราะเป็นโค้ดที่มีอยู่แล้ว'],
      weak: ['ปิด', 'stack รันโค้ดได้ ใส่ shellcode แล้วกระโดดไปรันได้เลย'],
    },
  },
  pie: {
    name: 'PIE',
    what: 'โปรแกรมถูก compile ให้โหลดที่ address ไหนก็ได้ ตำแหน่งจะสุ่มทุกครั้งเมื่อ ASLR เปิด',
    yes: 'safe',
    no: 'weak',
    states: {
      safe: ['เปิด', 'เมื่อ ASLR เปิด address ของฟังก์ชันและ gadget จะเปลี่ยนทุกครั้ง ต้อง leak address ของโปรแกรมก่อน ถ้า ASLR ปิดจะอยู่ที่เดิมทุกครั้ง'],
      weak: ['ปิด', 'address ของฟังก์ชันและ gadget คงที่ ใช้ค่าที่อ่านจากไฟล์ได้ทันที'],
    },
  },
  aslr: {
    name: 'ASLR',
    what: 'ระบบปฏิบัติการสุ่มตำแหน่งของ stack, heap และ library ทุกครั้งที่รัน',
    yes: 'safe',
    no: 'weak',
    states: {
      safe: ['เปิด', 'address ของ stack, heap และ libc เปลี่ยนทุกครั้ง ต้อง leak ก่อนถึงจะรู้ว่าอยู่ที่ไหน'],
      partial: ['บางส่วน', 'stack และ library ถูกสุ่ม แต่ heap ยังอยู่ต่อจากโปรแกรมเหมือนเดิม'],
      weak: ['ปิด', 'libc และ heap อยู่ที่เดิมทุกครั้ง ใช้ค่าที่เห็นใน gdb ได้ ส่วน address บน stack ใน gdb ยังต่างจากตอนรันปกติ เพราะ environment variable และ path ของโปรแกรมไม่เหมือนกัน'],
    },
  },
  fortify: {
    name: 'FORTIFY',
    what: 'compiler เปลี่ยนฟังก์ชันอย่าง strcpy และ memcpy เป็นแบบที่ตรวจขนาดปลายทาง',
    yes: 'safe',
    no: 'weak',
    states: {
      safe: ['เปิด', 'overflow ผ่านฟังก์ชันที่ compiler รู้ขนาด buffer จะถูกจับ จุดที่ไม่รู้ขนาดยังใช้ได้'],
      weak: ['ปิด', 'strcpy, memcpy และ printf ไม่มีการตรวจขนาดเพิ่ม'],
    },
  },
  cet: {
    name: 'CET',
    what: 'CPU ตรวจ return address กับ shadow stack และตรวจปลายทางของ call กับ jmp',
    yes: 'safe',
    no: 'weak',
    states: {
      safe: ['เปิด', 'ROP และการกระโดดเข้ากลางฟังก์ชันจะถูกจับ ถ้าเครื่องและ kernel รองรับ'],
      weak: ['ปิด', 'ไม่มี shadow stack และ IBT ใช้ ROP ได้ตามปกติ'],
    },
  },
  shstk: {
    name: 'SHSTK',
    what: 'shadow stack เก็บ return address อีกชุดที่โปรแกรมเขียนเองไม่ได้',
    yes: 'safe',
    no: 'weak',
    states: {
      safe: ['เปิด', 'return address ที่ถูกเขียนทับจะไม่ตรงกับ shadow stack แล้วโปรแกรมหยุด ถ้าเครื่องและ kernel รองรับ'],
      weak: ['ปิด', 'เขียนทับ return address แล้ว ret ไปได้ตามปกติ'],
    },
  },
  ibt: {
    name: 'IBT',
    what: 'call และ jmp ผ่าน pointer ต้องไปลงที่คำสั่ง endbr64 เท่านั้น',
    yes: 'safe',
    no: 'weak',
    states: {
      safe: ['เปิด', 'กระโดดผ่าน pointer เข้ากลางฟังก์ชันไม่ได้ ไปได้แค่ต้นฟังก์ชัน ถ้าเครื่องและ kernel รองรับ'],
      weak: ['ปิด', 'กระโดดผ่าน pointer ไป address ไหนของโค้ดก็ได้'],
    },
  },
  rwx: {
    name: 'RWX',
    what: 'พื้นที่ในหน่วยความจำที่ทั้งเขียนได้และรันได้',
    yes: 'weak',
    no: 'safe',
    states: {
      safe: ['ไม่มี', 'ไม่มีพื้นที่ที่เขียนแล้วรันได้ ต้องใช้โค้ดที่มีอยู่แล้ว'],
      weak: ['มี', 'เขียน shellcode ลงพื้นที่นั้นแล้วกระโดดไปรันได้เลย'],
    },
  },
  stripped: {
    name: 'Stripped',
    what: 'ชื่อฟังก์ชันและตัวแปรถูกลบออกจากไฟล์',
    yes: 'safe',
    no: 'partial',
    states: {
      safe: ['ใช่', 'ไม่มีชื่อฟังก์ชันให้ดู ต้องหา main และฟังก์ชันอื่นเองตอน reverse'],
      partial: ['ไม่ใช่', 'ยังมีชื่อฟังก์ชัน หา main หรือ win ใน gdb ได้ตามชื่อ'],
    },
  },
};

/** How the tools name each protection (lowercase) -> key of KINDS. */
const NAMES: Record<string, string> = {
  relro: 'relro',
  canary: 'canary',
  'stack canary': 'canary',
  stack: 'canary',
  nx: 'nx',
  pie: 'pie',
  aslr: 'aslr',
  fortify: 'fortify',
  cet: 'cet',
  shstk: 'shstk',
  ibt: 'ibt',
  rwx: 'rwx',
  stripped: 'stripped',
  symbols: 'stripped',
};
const HAND_WRITTEN = ['canary', 'nx', 'pie', 'relro', 'aslr', 'fortify', 'cet', 'shstk', 'ibt', 'rwx', 'stripped'];
/** randomize_va_space: 1 moves the stack and the libraries but leaves the heap behind the program; only 2 moves it too. */
const VA_SPACE: Level[] = ['weak', 'partial', 'safe'];

/** Terminal colours, which come along when output is copied from a log. */
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
/** One hand-written word. Lines are cut into words first; one pattern over a whole line of pairs backtracks without end. */
const PAIR = /^([a-z]+)=([\w-]+)$/i;
/** `    NX:       NX enabled`, also behind pwntools' `[*]` and with gef's padding before the colon (trimmed off the name later). */
const KEYED = /^(?:\[[*+!]\]\s*)?([A-Za-z][\w ]*):\s*(\S.*)$/;
/** checksec.sh pads its values with spaces or tabs. */
const COLUMNS = /\s{2,}|\t/;
/** Its column names. Not split on padding: a terminal may turn the tab between two names into one space. */
const HEADER = /STACK CANARY|\w+/gi;
// "No canary found" holds a yes word too, so no is asked first.
const NO = /^(?:no|off|0|false|none)\b|\b(?:not|disabled|unknown|missing)\b|[✘✗]/i;
const YES = /^(?:on|1|true)$|\b(?:yes|enabled|found|full|has|symbols|dso)\b|[✓✔]/i;

/** What a tool's or an author's words say about one protection; undefined when they say nothing we know. */
function read(name: string, value: string): Protection | undefined {
  const key = name.trim().toLowerCase().replace(/\s+/g, ' ');
  // Newer pwntools prints a second `Stack:` line, about the stack being executable.
  if (key === 'stack' && /executable/i.test(value)) return { id: 'rwx', level: 'weak' };
  const id = own(NAMES, key);
  if (!id) return undefined;
  const kind = KINDS[id];
  // Before the yes and no below, which would read 1 as on and refuse 2.
  if (id === 'aslr' && /^[012]$/.test(value.trim())) return { id, level: VA_SPACE[Number(value)] };
  const detail = /\((0x[0-9a-f]+)\)/i.exec(value)?.[1];
  if (/partial/i.test(value)) return kind.states.partial && { id, level: 'partial', detail };
  const said = NO.test(value) ? false : YES.test(value) ? true : undefined;
  if (said === undefined) return undefined;
  // checksec.sh counts symbols; having them is the opposite of being stripped.
  const yes = key === 'symbols' ? !said : said;
  return { id, level: yes ? kind.yes : kind.no, detail };
}

/** The words of a line, with `nx = on` closed up to `nx=on`. */
function words(row: string): string[] {
  const closed = row.split('=').map((part) => part.trim());
  return closed.join('=').split(/[\s,]+/).filter(Boolean);
}

/**
 * `canary=off` as an author wrote it; undefined for a word that is not `key=value` at all.
 * A word of that shape with a name or a state we do not know is a typo: reported, not skipped.
 */
function pair(word: string, line: number): Protection | undefined {
  const match = PAIR.exec(word);
  if (!match) return undefined;
  const name = match[1].toLowerCase();
  if (!HAND_WRITTEN.includes(name)) throw new BlockError(line, `ไม่รู้จัก "${match[1]}" ใช้ได้: ${HAND_WRITTEN.join(', ')}`);
  const item = read(name, match[2]);
  if (!item) {
    const allowed = KINDS[name].states.partial ? 'on, partial หรือ off' : 'on หรือ off';
    throw new BlockError(line, `${name}=${match[2]} อ่านไม่ออก ใส่ได้: ${allowed}${name === 'aslr' ? ' หรือเลข 0, 1, 2 ของ randomize_va_space' : ''}`);
  }
  return item;
}

/**
 * The paragraph form, `checksec: canary=off nx=on`: one line of `key=value` words and nothing else.
 * undefined when it is something else, such as a sentence that happens to start with "checksec:".
 * A misspelt pair throws wherever it stands, so that a typo is not taken for prose and left unnoticed.
 */
export function parseChecksecWords(text: string): Protection[] | undefined {
  const found = new Map<string, Protection>();
  let prose = false;
  for (const word of words(text)) {
    // Line 0: the paragraph as a whole.
    const item = pair(word, 0);
    if (item) found.set(item.id, item);
    else prose = true;
  }
  return prose ? undefined : [...found.values()];
}

/** Reads hand-written `key=value` pairs or pasted tool output. `line` is where `text` starts in its block, for errors. */
export function parseChecksec(text: string, line = 1): Protection[] {
  // Keyed by id: a later line about the same protection replaces the earlier one in place.
  const found = new Map<string, Protection>();
  const add = (item: Protection | undefined) => item && found.set(item.id, item);
  let header: string[] | undefined;

  for (const [index, raw] of text.replace(ANSI, '').split('\n').entries()) {
    const row = raw.trim();
    if (!row) continue;
    const written = words(row);
    if (written.every((word) => PAIR.test(word))) {
      for (const word of written) add(pair(word, line + index));
    } else if (header) {
      const cells = row.split(COLUMNS);
      header.forEach((name, i) => cells[i] && add(read(name, cells[i])));
      header = undefined;
    } else if (/^RELRO\s+STACK CANARY\s/i.test(row)) {
      header = row.match(HEADER) ?? [];
    } else {
      const keyed = KEYED.exec(row);
      if (keyed) add(read(keyed[1], keyed[2]));
    }
  }
  if (!found.size) throw new BlockError(line, 'ไม่พบข้อมูล checksec เขียนเช่น canary=off nx=on pie=off หรือวางผลจาก checksec');
  return [...found.values()];
}

/** Lucide's shield with a check, a half, or a cross inside: the state reads without colour too. */
const SHIELD =
  'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z';
const SIGNS: Record<Level, string> = {
  safe: 'm8 12 3 3 5-6',
  partial: 'M4 12h16v1c0 5-3.5 7.5-8 9-4.5-1.5-8-4-8-9z',
  weak: 'm15 9-6 6m0-6 6 6',
};

function badge(item: Protection): Hast {
  const kind = KINDS[item.id];
  const [word] = kind.states[item.level] as [string, string];
  return h(
    'span',
    { className: ['cs-badge'], dataLevel: item.level, title: `${kind.name} ${word}: ${kind.what}` },
    h('span', { className: ['cs-name'] }, kind.name),
    h(
      'span',
      { className: ['cs-state'] },
      h(
        'svg',
        {
          className: ['cs-icon'],
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          ariaHidden: 'true',
        },
        h('path', { d: SHIELD }),
        h('path', { d: SIGNS[item.level], ...(item.level === 'partial' && { fill: 'currentColor' }) }),
      ),
      word,
    ),
  );
}

/** A row of badges. Phrasing content, so it may sit inside a paragraph or a card alike. */
export function badges(list: Protection[]): Hast {
  return h('span', { className: ['cs-badges'] }, list.map(badge));
}

export function render(source: string, meta: Meta): Hast {
  const list = parseChecksec(source);
  return card(
    { kind: 'checksec', title: meta.title ?? 'checksec' },
    h(
      'ul',
      { className: ['cs-list'] },
      list.map((item) =>
        h(
          'li',
          {},
          badge(item),
          h(
            'span',
            { className: ['cs-line'] },
            (KINDS[item.id].states[item.level] as [string, string])[1],
            item.detail && [' โหลดที่ ', h('code', {}, item.detail)],
          ),
        ),
      ),
    ),
  );
}
