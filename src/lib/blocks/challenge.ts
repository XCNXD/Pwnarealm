import { badges, parseChecksec } from './checksec.ts';
import { controls, output, sha256, solvedBadge } from './quiz.ts';
import { BlockError, card, claimExercise, copyButton, h, inline, scrollable, type Hast, type Meta, type Page } from './shared.ts';

/**
 * A task for the reader, with what they need to start and a flag to hand in:
 *
 *   ```challenge
 *   id: ret2win-1                    needed once there is a flag: the solved state is saved under it
 *   title: ret2win ด่านแรก
 *   level: ง่าย                       ง่าย กลาง ยาก โหด, or easy medium hard insane
 *   goal: ทำให้โปรแกรมพิมพ์ `You win!`
 *   file: /downloads/bof1.zip        file, build, run and hint may repeat
 *   build: gcc vuln.c -no-pie -o chall
 *   run: nc pwn.example.com 1337
 *   checksec: canary=off nx=on pie=off
 *   hint: ต้องเขียนกี่ byte ถึงจะถึง return address
 *   flag: sha256:9f86d0…             SHA-256 of the flag, never the flag: the repo is public
 *   ```
 *
 * `<pwn-solve>` (src/scripts/practice.ts) hashes what the reader types and compares.
 */
const LINE = /^([a-z]+)\s*:\s*(.*)$/i;
const ONCE = ['id', 'title', 'level', 'goal', 'checksec', 'flag'];
const REPEATED = ['file', 'build', 'run', 'hint'];
const LEVELS = [
  ['ง่าย', 'easy'],
  ['กลาง', 'medium'],
  ['ยาก', 'hard'],
  ['โหด', 'insane'],
];
const COMMANDS = { build: 'คอมไพล์', run: 'รัน' };

interface Field {
  line: number;
  value: string;
}

function parse(source: string) {
  const once = new Map<string, Field>();
  const repeated: Record<string, Field[]> = { file: [], build: [], run: [], hint: [] };
  for (const [i, raw] of source.split('\n').entries()) {
    if (!raw.trim()) continue;
    const line = i + 1;
    const match = LINE.exec(raw.trim());
    if (!match) throw new BlockError(line, 'เขียนเป็น ชื่อ: ค่า เช่น title: ret2win ด่านแรก');
    const key = match[1].toLowerCase();
    const value = match[2].trim();
    if (!ONCE.includes(key) && !REPEATED.includes(key)) {
      throw new BlockError(line, `ไม่รู้จัก ${key}: ใช้ได้แค่ ${[...ONCE, ...REPEATED].join(', ')}`);
    }
    if (!value) throw new BlockError(line, `${key}: ยังไม่มีค่า`);
    if (once.has(key)) throw new BlockError(line, `${key}: ใส่ได้ครั้งเดียว`);
    if (ONCE.includes(key)) once.set(key, { line, value });
    else repeated[key].push({ line, value });
  }
  return { once, repeated };
}

/** The level as 1-4 filled pips beside its Thai name. */
function level({ line, value }: Field) {
  const rank = LEVELS.findIndex((names) => names.includes(value.toLowerCase())) + 1;
  if (!rank) throw new BlockError(line, `ไม่รู้จักระดับ ${value} ใช้ได้: ${LEVELS.map(([thai]) => thai).join(', ')}`);
  return h(
    'span',
    { className: ['ch-level'], dataLevel: String(rank), title: `ระดับ ${rank} จาก ${LEVELS.length}` },
    h(
      'span',
      { className: ['ch-pips'], ariaHidden: 'true' },
      LEVELS.map((_, i) => h('i', i < rank ? { className: ['on'] } : {})),
    ),
    LEVELS[rank - 1][0],
  );
}

// A `flag:` line whose value is the flag itself rather than its hash.
const PLAIN_FLAG = /^([ \t]*flag[ \t]*:[ \t]*)(?!sha256:)(\S.*)$/gim;

/**
 * A flag written as it is gets refused with the line to paste instead. Checked before anything
 * else in the block and reported without the flag: the error box prints the block's text into
 * the published page, where the flag would be as readable as in the repo.
 */
function refusePlainFlag(source: string) {
  const [plain] = source.matchAll(PLAIN_FLAG);
  if (!plain) return;
  throw new BlockError(
    source.slice(0, plain.index).split('\n').length,
    `repo นี้เปิดสาธารณะ อย่าเขียน flag ตรง ๆ ให้วางบรรทัดนี้แทน flag: sha256:${sha256(plain[2].trim())}`,
    source.replace(PLAIN_FLAG, '$1••••'),
  );
}

/** The hash a reader's flag must match. */
function flagHash({ line, value }: Field) {
  const hash = /^sha256:\s*([0-9a-f]{64})$/i.exec(value);
  if (!hash) throw new BlockError(line, 'หลัง sha256: ต้องเป็นเลขฐานสิบหก 64 ตัว');
  return hash[1].toLowerCase();
}

function download({ line, value }: Field) {
  const local = value.startsWith('/');
  if (!local && !/^https?:\/\//.test(value)) {
    throw new BlockError(line, 'file: ใส่ path ที่ขึ้นต้นด้วย / หรือ URL เช่น /downloads/bof1.zip');
  }
  const name = value.replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').at(-1)!;
  const how = local ? { download: true } : { target: '_blank', rel: 'noopener noreferrer' };
  return h('a', { className: ['ch-file'], href: value, ...how }, name);
}

const row = (label: string, content: Hast) =>
  h('div', { className: ['ch-row'] }, h('span', { className: ['ch-label'] }, label), content);

export function render(source: string, meta: Meta, page: Page): Hast {
  refusePlainFlag(source);
  const { once, repeated } = parse(source);
  const title = once.get('title')?.value ?? meta.title;
  if (!title) throw new BlockError(0, 'ยังไม่มีชื่อโจทย์ เพิ่มบรรทัด title: ชื่อโจทย์');
  const id = once.get('id');
  if (id && !/^[a-z0-9-]+$/.test(id.value)) throw new BlockError(id.line, 'id ใช้ได้แค่ a-z 0-9 และ - เช่น id: ret2win-1');
  const flag = once.get('flag');
  const hash = flag && flagHash(flag);
  if (flag && !id) throw new BlockError(flag.line, 'โจทย์ที่มี flag ต้องมี id ด้วย เพิ่มบรรทัดเช่น id: ret2win-1');
  const rank = once.get('level');
  const goal = once.get('goal');
  const checksec = once.get('checksec');
  const commands = (['build', 'run'] as const).flatMap((key) =>
    repeated[key].map(({ value }) =>
      row(COMMANDS[key], h('div', { className: ['ch-command'] }, h('code', scrollable(COMMANDS[key]), value), copyButton(value, 'คัดลอก'))),
    ),
  );
  if (id) claimExercise(page, id.value, id.line, `id ${id.value} ซ้ำกับโจทย์หรือคำถามอื่นในหน้านี้ ตั้ง id ใหม่`);
  // Not the id alone, which is the author's word and may equal the slug of a heading.
  const anchor = id && `challenge-${id.value}`;

  return card(
    {
      kind: 'challenge',
      title: [h('span', { className: ['ch-kind'] }, 'โจทย์'), title],
      actions: [rank && level(rank), hash && solvedBadge()],
      props: anchor ? { id: anchor } : undefined,
    },
    h(
      'div',
      { className: ['pr-body'] },
      goal && row('เป้าหมาย', h('p', {}, inline(goal.value))),
      repeated.file.length > 0 && row('ไฟล์', h('div', { className: ['ch-files'] }, repeated.file.map(download))),
      commands,
      checksec && row('การป้องกัน', badges(parseChecksec(checksec.value, checksec.line))),
      repeated.hint.length > 0 &&
        h(
          'div',
          { className: ['ch-hints'] },
          repeated.hint.map(({ value }, i) =>
            h('details', { className: ['ch-hint'] }, h('summary', {}, `คำใบ้ ${i + 1}`), h('p', {}, inline(value))),
          ),
        ),
      hash &&
        id &&
        h(
          'pwn-solve',
          { dataKey: id.value },
          h(
            'form',
            // method="dialog" for the reason quiz.ts gives: no script must not mean the flag in the address.
            { className: ['ch-flag'], method: 'dialog', dataFlag: hash },
            h('label', { className: ['ch-label'], htmlFor: `${anchor}-flag` }, 'Flag'),
            h('input', {
              className: ['pr-input'],
              id: `${anchor}-flag`,
              type: 'text',
              name: 'answer',
              autoComplete: 'off',
              autoCapitalize: 'off',
              spellCheck: 'false',
              placeholder: 'flag{...}',
            }),
            controls('ส่ง flag'),
            output(),
          ),
        ),
    ),
  );
}

/** The id of a challenge with a flag to check; src/lib/content.ts counts those as exercises. */
export function challengeId(source: string) {
  if (!/^\s*flag\s*:/im.test(source)) return undefined;
  return /^\s*id\s*:\s*(\S+)\s*$/im.exec(source)?.[1];
}
