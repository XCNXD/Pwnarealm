/**
 * What a reader has done, kept in this browser and nowhere else:
 *
 *   localStorage['pwn-progress'] = { "read": ["/pwnbook/…/"], "solved": ["/pwnbook/…/#ret2win-1"] }
 *
 * <pwn-solve>     the answer area of a ```challenge or ```quiz block (src/lib/blocks): checks
 *                 the answer and shows a saved right one as solved.
 * <pwn-progress>  wraps lesson lists and the "อ่านจบแล้ว" button: ticks read lessons, counts
 *                 solved exercises and points the index button at the first unread lesson.
 *                 On the Pwnbook page it also holds the "ความคืบหน้า" tools, which carry all
 *                 of this to another browser as a file, or clear it.
 *
 * Both are custom elements because they must show saved state the moment their HTML lands in
 * the page, be it a first load, a client-side navigation or the editor's live preview.
 * The last part places glossary definitions, which CSS alone already shows.
 */
import { normalizeAnswer } from '../lib/blocks/answer.ts';
import { fields, readJson, removeItem, strings, writeJson } from './storage.ts';

const STORE = 'pwn-progress';
type List = 'read' | 'solved';
type Progress = Record<List, string[]>;

/** Whatever is stored, as two lists of keys. */
function shape(value: unknown): Progress {
  const saved = fields(value);
  return { read: strings(saved.read), solved: strings(saved.solved) };
}

const load = () => readJson(STORE, shape);

function refresh() {
  for (const element of document.querySelectorAll<PwnSolve | PwnProgress>('pwn-solve, pwn-progress')) element.refresh();
}

function mark(list: List, key: string, on: boolean) {
  const progress = load();
  const keys = new Set(progress[list]);
  if (on) keys.add(key);
  else keys.delete(key);
  writeJson(STORE, { ...progress, [list]: [...keys] });
  refresh();
}

async function sha256(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Only the current document knows a typed quiz answer. A preview may replace its element,
// but a reload starts afresh. Never keep a flag or write an answer to browser storage.
const typedAnswers = new Map<string, { hashes: string; text: string }>();

class PwnSolve extends HTMLElement {
  constructor() {
    super();
    this.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.check();
    });
    this.addEventListener('click', (event) => {
      if (!(event.target as Element).closest('[data-reset]')) return;
      mark('solved', this.key, false);
      this.querySelector('input')!.focus();
    });
    // A new try: the verdict on the last one no longer describes what is on screen.
    this.addEventListener('input', () => {
      this.say('', '');
    });
  }

  /** Solved state belongs to the page the block is on: the same quiz id may exist in two lessons. */
  get key() {
    return `${decodeURI(location.pathname)}#${this.dataset.key}`;
  }

  connectedCallback() {
    this.refresh();
  }

  /** Follows the saved state. A block that already agrees is left alone, with whatever is half typed in it. */
  refresh() {
    const solved = load().solved.includes(this.key);
    if (solved !== this.hasAttribute('data-solved')) this.show(solved);
  }

  show(solved: boolean) {
    const form = this.querySelector('form')!;
    const reset = this.querySelector<HTMLElement>('[data-reset]')!;
    const why = this.querySelector<HTMLElement>('.qz-why');
    // The submit button is about to hide; a keyboard user must not be thrown back to the top of the page.
    const focused = this.contains(document.activeElement);

    this.toggleAttribute('data-solved', solved);
    reset.hidden = !solved;
    if (why) why.hidden = !solved;
    if (!solved) form.reset();
    for (const input of form.querySelectorAll('input')) {
      input.disabled = solved;
      // The right options can be shown even after a reload.
      if (solved && input.type !== 'text') input.checked = 'right' in input.dataset;
    }
    const answer = form.querySelector('.qz-answer');
    if (answer) {
      if (!solved) typedAnswers.delete(this.key);
      const accepted = typedAnswers.get(this.key);
      answer.textContent = accepted && accepted.hashes === form.dataset.answers ? accepted.text : '';
    }
    this.say(solved ? 'right' : '', solved ? 'ถูกต้อง' : '');
    if (solved && focused) reset.focus();
  }

  /** Each note stays with its option, even if only part of a multiple choice answer is right.
   * Also announce the notes with the verdict, without duplicating their markup or links. */
  say(state: '' | 'right' | 'wrong', verdict: string) {
    this.dataset.state = state;
    let feedback = '';
    for (const option of this.querySelectorAll<HTMLInputElement>('.qz-option input')) {
      const label = option.closest('label')!;
      const marked = state !== '' && option.checked;
      if (marked) label.dataset.mark = 'right' in option.dataset ? 'right' : 'wrong';
      else delete label.dataset.mark;
      const note = label.querySelector<HTMLElement>('.qz-feedback');
      if (!note) continue;
      note.hidden = !marked;
      if (marked) feedback += ` ${note.textContent}`;
    }

    const result = this.querySelector('.pr-result')!;
    // A solved quiz already says so in the title bar.
    result.classList.toggle('sr-only', state === 'right' && !this.querySelector('[data-flag]'));
    result.textContent = verdict;
    if (feedback) {
      const words = document.createElement('span');
      words.className = 'sr-only';
      words.textContent = feedback;
      result.append(words);
    }
  }

  async check() {
    const form = this.querySelector('form')!;
    const field = form.querySelector<HTMLInputElement>('.pr-input');
    const options = [...form.querySelectorAll<HTMLInputElement>('.qz-option input')];
    if (field ? !field.value.trim() : !options.some((option) => option.checked)) {
      return this.say('', field ? 'พิมพ์คำตอบก่อน' : 'เลือกคำตอบก่อน');
    }
    // Browsers hash only on https and localhost; a phone opening the dev server by IP gets neither.
    if (field && !crypto.subtle) return this.say('', 'ตรวจคำตอบได้เฉพาะบน https หรือ localhost');

    const typed = field?.value;
    const right = typed !== undefined
      ? await this.accepts(form, typed)
      : options.every((option) => option.checked === 'right' in option.dataset);
    if (right) {
      if (typed && form.dataset.answers) typedAnswers.set(this.key, { hashes: form.dataset.answers, text: typed });
      return mark('solved', this.key, true);
    }
    this.say('wrong', 'ยังไม่ใช่');
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.animate({ transform: ['none', 'translateX(-6px)', 'translateX(6px)', 'translateX(-3px)', 'none'] }, 300);
    }
  }

  /** A flag is compared as typed; a quiz answer in the form the build hashed it in. */
  async accepts(form: HTMLFormElement, typed: string) {
    const { flag, answers } = form.dataset;
    if (flag) return (await sha256(typed.trim())) === flag;
    return answers!.split(' ').includes(await sha256(normalizeAnswer(typed)));
  }
}

class PwnProgress extends HTMLElement {
  connectedCallback() {
    this.refresh();
  }

  refresh() {
    const progress = load();
    const read = new Set(progress.read);
    const solved = new Set(progress.solved);

    const lessons = [...this.querySelectorAll<HTMLElement>('[data-lesson]')];
    for (const lesson of lessons) {
      const path = lesson.dataset.lesson!;
      lesson.toggleAttribute('data-read', read.has(path));
      const count = lesson.querySelector('[data-solved-count]');
      // Counted against the exercises the lesson has today; an answer to a removed one does not show.
      if (count) {
        const done = lesson.dataset.exercises!.split(' ').filter((id) => solved.has(`${path}#${id}`));
        count.textContent = String(done.length);
      }
    }

    for (const section of this.querySelectorAll('[data-section]')) {
      const total = section.querySelectorAll('[data-lesson]').length;
      const done = section.querySelectorAll('[data-lesson][data-read]').length;
      section.querySelector('[data-section-count]')!.textContent = done ? `อ่านแล้ว ${done}/${total}` : `${total} บท`;
    }

    // The index button: "start" for a new reader, then the first lesson not read yet. The home
    // page has no lesson list to go by, so its button carries one in `data-lessons`.
    const resume = this.querySelector<HTMLAnchorElement>('[data-resume]');
    if (resume) {
      const all: { href: string; title: string }[] = resume.dataset.lessons
        ? JSON.parse(resume.dataset.lessons)
        : lessons.map((lesson) => ({ href: lesson.dataset.lesson!, title: lesson.dataset.title! }));
      const next = all.find((lesson) => !read.has(lesson.href));
      const started = next !== all[0];
      resume.href = (next ?? all[0]).href;
      if (!started) resume.textContent = resume.dataset.resume!;
      else resume.textContent = next ? `อ่านต่อ: ${next.title}` : 'อ่านครบทุกบทแล้ว อ่านบทแรกอีกรอบ';
    }

    for (const button of this.querySelectorAll<HTMLElement>('[data-read-toggle]')) {
      button.setAttribute('aria-pressed', String(read.has(button.dataset.readToggle!)));
    }

    // Shown once there is something to move or clear, and at /pwnbook/#progress, where a browser
    // that has nothing yet imports. Never hidden again here: the result of a reset stays readable.
    const tools = this.querySelector<HTMLDetailsElement>('[data-progress-tools]');
    const asked = location.hash === '#progress';
    if (tools && (asked || read.size > 0 || solved.size > 0)) tools.hidden = false;
    if (tools && asked) tools.open = true;
  }
}

/* ---------------------------------------------------------------------------
 * The "ความคืบหน้า" tools: progress as a file, to carry to another browser
 * ------------------------------------------------------------------------ */

const FILE_NAME = 'pwnarealm-progress.json';
/** Bytes. Thousands of lessons and exercises fit; a file beyond this is not one of ours. */
const MAX_FILE = 1_000_000;
const MAX_KEY = 300;
/** A read lesson is its path; a solved exercise is the path of its page, `#`, and its id. */
const VALID: Record<List, (key: unknown) => boolean> = {
  read: (key) => typeof key === 'string' && key.length <= MAX_KEY && key.startsWith('/') && !key.includes('#'),
  solved: (key) => typeof key === 'string' && key.length <= MAX_KEY && key.startsWith('/') && key.includes('#'),
};

/** What an exported file holds, or undefined for any other file. Fields a later version adds are ignored. */
function fromFile(text: string): Progress | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  const { read, solved } = fields(data);
  if (!Array.isArray(read) || !Array.isArray(solved)) return undefined;
  if (!read.every(VALID.read) || !solved.every(VALID.solved)) return undefined;
  return { read, solved };
}

function tell(control: Element, message: string) {
  control.closest('[data-progress-tools]')!.querySelector('[data-progress-status]')!.textContent = message;
}

function exportProgress(button: Element) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(load(), null, 2)], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: FILE_NAME }).click();
  // The download reads the address after this click has returned.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  tell(button, `ส่งออกเป็น ${FILE_NAME} แล้ว`);
}

/** Adds what the file holds to what this browser has; nothing here is lost. */
async function importProgress(input: HTMLInputElement) {
  const file = input.files?.[0];
  if (!file) return;
  // So that choosing the same file again, after fixing it, is a change too.
  input.value = '';
  const incoming = file.size <= MAX_FILE ? fromFile(await file.text().catch(() => '')) : undefined;
  if (!incoming) return tell(input, 'ไฟล์นี้ไม่ใช่ไฟล์ความคืบหน้าของ PwnArEalm');
  const before = load();
  const after: Progress = {
    read: [...new Set([...before.read, ...incoming.read])],
    solved: [...new Set([...before.solved, ...incoming.solved])],
  };
  writeJson(STORE, after);
  refresh();
  tell(input, `นำเข้าแล้ว บทที่อ่านเพิ่ม ${after.read.length - before.read.length} โจทย์เพิ่ม ${after.solved.length - before.solved.length}`);
}

function resetProgress(button: Element) {
  if (!confirm('ล้างบทที่อ่านแล้วและโจทย์ที่ทำแล้วทั้งหมดในเบราว์เซอร์นี้ใช่ไหม ย้อนกลับไม่ได้')) return;
  removeItem(STORE);
  typedAnswers.clear();
  refresh();
  tell(button, 'ล้างแล้ว');
}

/** Room, in px, kept between a definition and the edge of the screen, and between it and its word. */
const EDGE = 8;
const GAP = 6;
/** How long, in ms, a definition stays once the pointer has left it: time to cross over to it, or to come back. */
const LINGER = 250;
let shown: HTMLElement | undefined;
let closing: number | undefined;

/**
 * A glossary definition sits under its word by CSS alone. That is clipped inside a table that
 * scrolls sideways and can run off a phone's screen, so it is pinned to the viewport instead:
 * under the word when there is room, above it otherwise, and never past the left or right edge.
 *
 * It is pinned as a popover, in the browser's top layer. `position: fixed` alone is measured
 * from the nearest transformed ancestor and clipped by its overflow, and a blog article is
 * such an ancestor: its entrance animation leaves a transform behind.
 */
function place(term: HTMLElement) {
  const tip = term.querySelector<HTMLElement>('.gl-tip')!;
  const pin = (x: number, y: number) => {
    term.style.setProperty('--gl-x', `${x}px`);
    term.style.setProperty('--gl-y', `${y}px`);
  };
  // Opened once and left open: whether it is seen stays up to `data-open`.
  if (!tip.matches(':popover-open')) {
    tip.popover = 'manual';
    tip.showPopover();
  }
  term.dataset.placed = '';
  // Measured in the corner, where nothing squeezes it narrower than it wants to be.
  pin(0, 0);
  const { offsetWidth: width, offsetHeight: height } = tip;
  const { clientWidth, clientHeight } = document.documentElement;
  // A word that wraps has one box per line; the definition goes with the first.
  const [word] = term.getClientRects();
  const fitsBelow = word.bottom + GAP + height + EDGE <= clientHeight;
  const fitsAbove = word.top - GAP - height >= EDGE;
  pin(
    Math.max(EDGE, Math.min(word.left, clientWidth - width - EDGE)),
    fitsBelow || !fitsAbove ? word.bottom + GAP : word.top - GAP - height,
  );
}

if (!customElements.get('pwn-solve')) {
  customElements.define('pwn-solve', PwnSolve);
  customElements.define('pwn-progress', PwnProgress);

  // The address changes only after the new page is swapped in, so blocks that came with it
  // looked up their state under the old one. Still before the first paint of the new page.
  document.addEventListener('astro:after-swap', refresh);
  // Another tab of the site solved or read something.
  window.addEventListener('storage', (event) => {
    if (event.key === STORE) refresh();
  });

  // The tools show at /pwnbook/#progress, also when that address is typed on the page itself.
  window.addEventListener('hashchange', refresh);

  document.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLElement>('[data-read-toggle]');
    if (button) mark('read', button.dataset.readToggle!, button.getAttribute('aria-pressed') !== 'true');

    const tool = (event.target as Element).closest<HTMLElement>('[data-progress]');
    if (tool?.dataset.progress === 'export') exportProgress(tool);
    else if (tool?.dataset.progress === 'reset') resetProgress(tool);
    else if (tool) tool.closest('[data-progress-tools]')!.querySelector<HTMLInputElement>('[data-progress-file]')!.click();
  });
  document.addEventListener('change', (event) => {
    const input = (event.target as Element).closest<HTMLInputElement>('[data-progress-file]');
    if (input) void importProgress(input);
  });

  /**
   * The definition is shown by `data-open`, which the pointer and the focus both set, rather
   * than by :hover and :focus-within. Under those its link could not be reached. Placing the
   * definition moves it for an instant, which was enough for :hover to lose the pointer; and
   * between leaving the word and arriving at the link nothing has the focus, so :focus-within
   * hid the link before it could take it. Now the word and the definition are one target: the
   * pointer may cross from one to the other, and leaving both closes it a moment later.
   */
  const open = (event: Event) => {
    const term = (event.target as Element).closest<HTMLElement>('.gl');
    if (!term) return;
    clearTimeout(closing);
    if (shown && shown !== term) delete shown.dataset.open;
    // Placed when it appears, not again for every move inside it.
    const fresh = term !== shown || !('open' in term.dataset);
    shown = term;
    delete term.dataset.closed;
    term.dataset.open = '';
    if (fresh) place(term);
  };
  document.addEventListener('pointerover', open);
  document.addEventListener('focusin', open);
  document.addEventListener('pointerout', (event) => {
    const term = (event.target as Element).closest<HTMLElement>('.gl');
    if (!term || term.contains(event.relatedTarget as Node | null)) return;
    clearTimeout(closing);
    closing = window.setTimeout(() => {
      // Still in use by the keyboard, or after a tap: that one closes when the focus leaves.
      if (!term.matches(':focus-within')) delete term.dataset.open;
    }, LINGER);
  });
  document.addEventListener('focusout', (event) => {
    const term = (event.target as Element).closest<HTMLElement>('.gl');
    // From the word to the link of its definition is not leaving; nor is it while the pointer is still there.
    if (!term || term.contains(event.relatedTarget as Node | null) || term.matches(':hover')) return;
    delete term.dataset.open;
  });
  document.addEventListener(
    'scroll',
    () => {
      if (shown && 'open' in shown.dataset) place(shown);
    },
    { capture: true, passive: true },
  );
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !shown || !('open' in shown.dataset)) return;
    // Hidden although the pointer may still be on it; it comes back on the next visit.
    shown.dataset.closed = '';
    delete shown.dataset.open;
    if (shown.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  });
}
