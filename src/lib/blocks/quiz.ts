import { createHash } from 'node:crypto';
import { normalizeAnswer } from './answer.ts';
import { BlockError, card, claimExercise, h, inline, type Hast, type Meta, type Page } from './shared.ts';

/**
 * A question the reader answers on the page:
 *
 *   ```quiz
 *   id: offset                       optional; without it the id comes from the question
 *   ต้องเขียนกี่ byte ถึงจะถึง return address?
 *   ( ) 32 :: ลืมนับ saved rbp ไป 8 byte      `:: text` is shown when that option is picked
 *   (x) 40
 *   ? `buf` 32 byte + saved rbp 8 byte      shown after the right answer
 *   ```
 *
 * `( )` is one right option, `[ ]` several. `answer: 40 | สี่สิบ` instead of options asks for
 * typed text; the accepted answers reach the page only as SHA-256 of their normalised form.
 * `<pwn-solve>` (src/scripts/practice.ts) checks the answer and remembers a right one.
 */
interface Option {
  line: number;
  multiple: boolean;
  right: boolean;
  text: string;
  feedback?: string;
}

const ID = /^id:\s*(.*)$/i;
const OPTION = /^(?:\(([ x]?)\)|\[([ x]?)\])(?:\s+(.*))?$/i;
const ANSWER = /^answer:\s*(.*)$/i;
const FEEDBACK = /^(.*?)\s+::\s+(.*)$/;

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/**
 * The id, the question, and everything from the first option on; blank lines dropped.
 * Without an `id:` line the question names the quiz, so editing its options keeps the saved answer.
 */
function split(source: string) {
  const lines = source
    .split('\n')
    .map((text, i) => ({ no: i + 1, text: text.trim() }))
    .filter((line) => line.text);
  const written = ID.exec(lines[0]?.text ?? '')?.[1];
  const body = written === undefined ? lines : lines.slice(1);
  const start = body.findIndex(({ text }) => OPTION.test(text) || ANSWER.test(text));
  const question = body.slice(0, start < 0 ? body.length : start);
  const id = written || `q-${sha256(question.map((line) => line.text).join('\n')).slice(0, 8)}`;
  return { written, id, top: lines[0]?.no ?? 1, question, rest: body.slice(question.length) };
}

/** The name a quiz is saved under. src/lib/content.ts needs it to count exercises without rendering them. */
export const quizId = (source: string) => split(source).id;

function checkOptions(options: Option[]) {
  const [first] = options;
  const mixed = options.find((option) => option.multiple !== first.multiple);
  if (mixed) {
    throw new BlockError(mixed.line, 'อย่าปน ( ) กับ [ ] ในข้อเดียว ใช้ ( ) เมื่อถูกข้อเดียว ใช้ [ ] เมื่อถูกหลายข้อ');
  }
  if (options.length < 2) throw new BlockError(first.line, 'ต้องมีอย่างน้อย 2 ตัวเลือก');
  const right = options.filter((option) => option.right);
  if (!right.length) throw new BlockError(first.line, 'ยังไม่มีข้อถูก ใส่ x ในข้อที่ถูก เช่น (x) 40');
  if (!first.multiple && right.length > 1) {
    throw new BlockError(right[1].line, '( ) ถูกได้ข้อเดียว ถ้าถูกหลายข้อให้เขียนทุกข้อเป็น [ ] และ [x]');
  }
}

function parse(source: string) {
  const { written, id, top, question, rest } = split(source);
  if (written !== undefined && !/^[a-z0-9-]+$/.test(written)) {
    throw new BlockError(top, 'id ใช้ได้แค่ a-z 0-9 และ - เช่น id: offset');
  }
  if (!question.length) throw new BlockError(rest[0]?.no ?? top, 'ยังไม่มีคำถาม เขียนคำถามไว้ก่อนตัวเลือก');
  if (!rest.length) {
    throw new BlockError(question.at(-1)!.no, 'ยังไม่มีตัวเลือก เขียน ( ) ข้อผิด กับ (x) ข้อถูก หรือ answer: คำตอบ');
  }

  const options: Option[] = [];
  const answers = new Set<string>();
  const why: string[] = [];
  let answerLine = 0;
  for (const { no, text } of rest) {
    const option = OPTION.exec(text);
    const answer = ANSWER.exec(text);
    if (option) {
      if (!option[3]) throw new BlockError(no, 'ตัวเลือกนี้ยังว่าง เขียนข้อความต่อท้าย เช่น ( ) 32');
      const feedback = FEEDBACK.exec(option[3]);
      options.push({
        line: no,
        multiple: option[2] !== undefined,
        right: (option[1] ?? option[2]).toLowerCase() === 'x',
        text: feedback?.[1] ?? option[3],
        feedback: feedback?.[2],
      });
    } else if (answer) {
      answerLine ||= no;
      // A set: `40 | 0x28` is one answer written twice.
      for (const accepted of answer[1].split('|').map(normalizeAnswer)) if (accepted) answers.add(accepted);
    } else if (text.startsWith('?')) {
      why.push(text.slice(1).trim());
    } else {
      throw new BlockError(no, 'อ่านบรรทัดนี้ไม่ออก หลังคำถามเขียนได้แค่ตัวเลือก ( ) (x) หรือ ? คำอธิบาย');
    }
  }

  if (answerLine && options.length) throw new BlockError(answerLine, 'ใช้ answer: หรือตัวเลือกอย่างเดียว ไม่ใช้ปนกัน');
  if (answerLine && !answers.size) throw new BlockError(answerLine, 'answer: ยังไม่มีคำตอบ เขียนเช่น answer: 40 | สี่สิบ');
  if (!answerLine) checkOptions(options);
  return { id, named: written !== undefined, top, question, options, answers: [...answers], why };
}

/** The pieces `<pwn-solve>` looks for; challenge.ts builds its flag form from the same ones. */
export const solvedBadge = () => h('span', { className: ['pr-done'] }, 'ผ่านแล้ว');

export const controls = (submit: string) =>
  h(
    'div',
    { className: ['pr-row'] },
    h('button', { type: 'submit', className: ['blk-btn', 'pr-submit'] }, submit),
    h('button', { type: 'button', className: ['blk-btn'], dataReset: true, hidden: true }, 'ทำใหม่'),
  );

/** Where the verdict appears; a live region, so a screen reader says it without moving focus. */
export const output = (...after: (Hast | false)[]) =>
  h('div', { className: ['pr-out'], ariaLive: 'polite' }, h('p', { className: ['pr-result'] }), after);

export function render(source: string, meta: Meta, page: Page): Hast {
  const { id, named, top, question, options, answers, why } = parse(source);
  claimExercise(
    page,
    id,
    top,
    named
      ? `id ${id} ซ้ำกับโจทย์หรือคำถามอื่นในหน้านี้ ตั้ง id ใหม่`
      : 'คำถามนี้ซ้ำกับอีกข้อในหน้านี้ ใส่บรรทัด id: ให้ข้อนี้ เช่น id: offset-2',
  );
  // Not the id alone, which is the author's word and may equal the slug of a heading.
  const anchor = `quiz-${id}`;
  const label = `${anchor}-q`;
  const multiple = options[0]?.multiple;

  const choices = h(
    'div',
    { className: ['qz-options'], role: multiple ? 'group' : 'radiogroup', ariaLabelledBy: label },
    multiple && h('p', { className: ['qz-note'] }, 'เลือกได้หลายข้อ'),
    options.map((option, i) =>
      h(
        'label',
        { className: ['qz-option'] },
        h('input', {
          type: multiple ? 'checkbox' : 'radio',
          name: id,
          value: String(i),
          ...(option.right && { dataRight: true }),
        }),
        h('span', {}, inline(option.text)),
        // Kept out of sight here; the script copies it into the verdict when this option is picked.
        option.feedback && h('span', { className: ['qz-feedback'], hidden: true }, inline(option.feedback)),
      ),
    ),
  );
  const typed = h('input', {
    className: ['pr-input'],
    type: 'text',
    name: 'answer',
    ariaLabelledBy: label,
    autoComplete: 'off',
    autoCapitalize: 'off',
    spellCheck: 'false',
    placeholder: 'พิมพ์คำตอบ',
  });

  return card(
    { kind: 'quiz', title: meta.title ?? 'คำถามทบทวน', actions: [solvedBadge()], props: { id: anchor } },
    h(
      'pwn-solve',
      { dataKey: id },
      h(
        'form',
        // method="dialog" goes nowhere: Enter before the script has loaded, or with scripts off,
        // would otherwise reload the page with the answer in its address.
        { className: ['pr-body'], method: 'dialog', ...(answers.length > 0 && { dataAnswers: answers.map(sha256).join(' ') }) },
        h('div', { className: ['qz-question'], id: label }, question.map((line) => h('p', {}, inline(line.text)))),
        answers.length ? typed : choices,
        controls('ตรวจคำตอบ'),
        output(why.length > 0 && h('div', { className: ['qz-why'], hidden: true }, why.map((line) => h('p', {}, inline(line))))),
      ),
    ),
  );
}
