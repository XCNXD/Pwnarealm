import {
  ArrowDownToLine,
  Binary,
  Flag,
  FolderTree,
  KeyRound,
  Layers,
  Lightbulb,
  ListChecks,
  Map as MapIcon,
  MemoryStick,
  Package,
  PanelTop,
  ShieldCheck,
  SquareTerminal,
  TextCursorInput,
  Workflow,
  type LucideIcon,
} from 'lucide-react';

/** A small working example of one block, as the "Block" menu of the editor inserts it. */
export interface BlockTemplate {
  label: string;
  /** The line under the label in the menu. */
  hint: string;
  icon: LucideIcon;
  text: string;
  /** The part of `text` left selected after inserting, so typing replaces it. */
  select: string;
}

const fenced = (info: string, ...lines: string[]) => ['```' + info, ...lines, '```', ''].join('\n');

/** Starting point for an animated memory diagram; the writing guide lists the full syntax. */
export const MEMORY_TEMPLATE = fenced(
  'memory',
  'title: ชื่อภาพ',
  'caption: คำอธิบายตอนเริ่ม',
  '[Stack]',
  'buf       | 00 00 00 00 00 00 00 00 <- rsp',
  'saved rbp | 0x00007fffffffde00 <- rbp',
  'ret       | 0x0000000000401176',
  '--- คำอธิบายขั้นที่ 1',
  'buf = 41 41 41 41 41 41 41 41 #gold',
  '--- คำอธิบายขั้นที่ 2',
  'saved rbp .. ret = 41 41 41 41 41 41 41 41 #red',
  'rsp -> ret',
);

export const BLOCKS: BlockTemplate[] = [
  {
    label: 'Memory',
    hint: 'ภาพ stack หรือ byte ที่ขยับทีละขั้น',
    icon: MemoryStick,
    text: MEMORY_TEMPLATE,
    select: 'ชื่อภาพ',
  },
  {
    label: 'Memory playground',
    hint: 'ให้คนอ่านพิมพ์ input แล้วดูว่าล้นไปทับอะไร',
    icon: TextCursorInput,
    text: fenced(
      'memory',
      'title: ลองพิมพ์ให้ล้น buf',
      '[Stack]',
      'buf[0:8]  | 00 00 00 00 00 00 00 00 <- rsp',
      'buf[8:16] | 00 00 00 00 00 00 00 00',
      'saved rbp | 0x00007fffffffde00 <- rbp',
      'ret       | 0x0000000000401176',
      'input: buf[0:8] .. ret | input ที่พิมพ์ให้โปรแกรม',
      'size: 16',
      'via: scanf',
      'start: AAAA',
      'when: ret = 0x401136 | `ret` ชี้ไป `win()` แล้ว #green',
      'when: ret changed | ทับ `ret` แล้ว โปรแกรมจะ crash #red',
      'when: length > 16 | ล้นออกนอก `buf` แล้ว #gold',
    ),
    select: 'ลองพิมพ์ให้ล้น buf',
  },
  {
    label: 'Payload',
    hint: 'payload ทีละท่อน พร้อม offset และโค้ด pwntools',
    icon: Package,
    text: fenced(
      'payload title="ret2win"',
      'win = 0x401136',
      'badchars: scanf',
      'mark: 32 = saved rbp',
      'mark: 40 = return address',
      '"A" * 32 | เต็ม buf #dim',
      '"B" * 8 | ทับ saved rbp #red',
      'p64(win) | ไป win() #green',
    ),
    select: 'ret2win',
  },
  {
    label: 'gdb session',
    hint: 'คำสั่งกับผลลัพธ์ใน gdb หรือ shell',
    icon: SquareTerminal,
    text: fenced(
      'gdb title="หา offset"',
      '$ gdb ./chall',
      '// ข้อความอธิบายแทรก ใช้ `code` ได้',
      'pwndbg> x/2gx $rsp',
      '0x7fffffffdd60: 0x4141414141414141 0x4141414141414141',
    ),
    select: 'หา offset',
  },
  {
    label: 'Challenge',
    hint: 'โจทย์ให้ลองทำ มีคำใบ้และช่องตรวจ flag',
    icon: Flag,
    text: fenced(
      'challenge',
      'id: ret2win-1',
      'title: ชื่อโจทย์',
      'level: ง่าย',
      'goal: ทำให้โปรแกรมพิมพ์ `You win!`',
      'build: gcc vuln.c -fno-stack-protector -no-pie -o chall',
      'run: ./chall',
      'checksec: canary=off nx=on pie=off',
      'hint: ต้องเขียนกี่ byte ถึงจะถึง return address',
      'hint: flag ตัวอย่างคือ `flag{example}` พิมพ์ flag จริงหลัง `flag:` แล้ว preview จะบอกบรรทัดที่ต้องใช้',
      'flag: sha256:959d80aeaf4b94c7432f70978f0e4dc6cc66523ed3d9ae189fbfb2069871864b',
    ),
    select: 'ชื่อโจทย์',
  },
  {
    label: 'Quiz',
    hint: 'คำถามสั้น ๆ ให้เลือกคำตอบ',
    icon: ListChecks,
    text: fenced(
      'quiz',
      'ต้องเขียนกี่ byte ถึงจะถึง return address?',
      '( ) 32 :: ลืมนับ saved rbp ไป 8 byte',
      '(x) 40',
      '( ) 48',
      '? `buf` 32 byte + saved rbp 8 byte',
    ),
    select: 'ต้องเขียนกี่ byte ถึงจะถึง return address?',
  },
  {
    label: 'Bits',
    hint: 'byte เดียวที่คนอ่านกด flip ทีละ bit แล้วเห็นค่าเปลี่ยน',
    icon: Binary,
    text: fenced('bits', 'title: ลอง flip ดู', 'value: 0x41', 'bit: 5', 'flips: 1', '0x41 = ตัว `A`', '0x61 = ตัว `a`'),
    select: 'ลอง flip ดู',
  },
  {
    label: 'checksec',
    hint: 'ป้ายบอกว่า binary เปิดการป้องกันอะไรไว้',
    icon: ShieldCheck,
    text: fenced('checksec', 'canary=off nx=on pie=off relro=partial'),
    select: 'canary=off nx=on pie=off relro=partial',
  },
  {
    label: 'vmmap',
    hint: 'แผนที่ memory ของ process',
    icon: MapIcon,
    text: fenced(
      'vmmap title="ไม่มี PIE"',
      'aslr: on',
      'mark: 0x7fffffffdd60 = rsp',
      '0x400000 0x401000 r--p 1000 0 /home/kali/chall',
      '0x401000 0x402000 r-xp 1000 1000 /home/kali/chall | โค้ดของเรา #red',
      '0x7ffffffde000 0x7ffffffff000 rw-p 21000 0 [stack]',
    ),
    select: 'ไม่มี PIE',
  },
  {
    label: 'Tree',
    hint: 'โครงสร้างโฟลเดอร์และไฟล์',
    icon: FolderTree,
    text: fenced(
      'tree',
      '~/pwnable/',
      '├── C/            # พื้นฐาน',
      '│   └── pointer.c',
      '└── exploit.py    # ไฟล์ที่เราเขียน #gold',
    ),
    select: '~/pwnable/',
  },
  {
    label: 'Stack (ภาพนิ่ง)',
    hint: 'memory layout บรรทัดละช่อง: address | ข้อมูล | หมายเหตุ',
    icon: Layers,
    text: fenced('stack title="คำอธิบาย"', 'rsp+0x00 | buff[32]', '...', '! rsp+0x28 | Return Address | เขียนทับตรงนี้'),
    select: 'คำอธิบาย',
  },
  {
    label: 'Flow',
    hint: 'ขั้นตอนจากบนลงล่าง มีลูกศรคั่น --- คือเส้นแบ่ง',
    icon: ArrowDownToLine,
    text: fenced('flow', 'program.exe | printf()', 'kernel32.dll | WriteFile()', '--- syscall', 'Kernel | ntoskrnl.exe'),
    select: 'program.exe | printf()',
  },
  {
    label: 'Chain',
    hint: 'กล่องที่ต่อกันด้วยลูกศร เช่น linked list',
    icon: Workflow,
    text: fenced('chain', 'head -> A { Next | Data } -> B { Next | Data } -> NULL'),
    select: 'head',
  },
  {
    label: 'Tabs',
    hint: 'หลาย block ซ้อนกัน สลับดูด้วยแท็บ',
    icon: PanelTop,
    text: `${fenced('c tab="C"', 'puts("สวัสดี");')}\n${fenced('python tab="Python"', 'print("สวัสดี")')}`,
    select: 'puts("สวัสดี");',
  },
  {
    label: 'Hint',
    hint: 'กล่องคำใบ้ที่พับไว้ กดแล้วค่อยเห็น',
    icon: Lightbulb,
    text: '> [!HINT]- คำใบ้\n> ข้อความคำใบ้\n',
    select: 'ข้อความคำใบ้',
  },
  {
    label: 'Solution',
    hint: 'กล่องเฉลยที่พับไว้ กดแล้วค่อยเห็น',
    icon: KeyRound,
    text: '> [!SOLUTION]- เฉลย\n> ข้อความเฉลย\n',
    select: 'ข้อความเฉลย',
  },
];
