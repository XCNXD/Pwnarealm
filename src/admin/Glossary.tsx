import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { inline, type Hast } from '../lib/blocks/shared';
import { api, errorText, inputCls, json, useSaveShortcut, type ListedEntry, type Notify } from './shared';

/** GET and PUT /glossary: src/content/glossary.yaml, and where its terms are marked by hand. */
interface GlossaryFile {
  terms: { id: string; term: string; aliases: string[]; short: string; link?: string }[];
  rev: string;
  used: Record<string, string[]>;
}

interface Row {
  /** Stable while the row is edited: its id may still be typed, and rows are filtered and removed. */
  key: number;
  id: string;
  term: string;
  /** As typed, commas and all; split only when saving. */
  aliases: string;
  short: string;
  link: string;
  /** Not in the file yet. Only then can the id change: pages already say `[[id]]` and link to /glossary/#id. */
  isNew?: boolean;
}

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Other names are told apart by a comma, of any keyboard, a semicolon or a new line. */
const aliasesOf = (typed: string) => typed.split(/[,，、;\n]+/).map((alias) => alias.trim()).filter(Boolean);
/** Two names the site finds by the same text: it reads any case, and a space, hyphen or underscore alike. */
const nameKey = (name: string) => name.trim().replace(/[\s_-]+/g, ' ').toLowerCase();
const namesOf = (row: Row) => [row.term, ...aliasesOf(row.aliases)].map(nameKey).filter(Boolean);
const textOf = (node: Hast): string => node.value ?? (node.children ?? []).map(textOf).join('');

/** What is wrong with each row, by its key. The server checks the same and more (the link); this is to say it while typing. */
function problemsOf(rows: Row[]) {
  const ids = new Map<string, number>();
  const names = new Map<string, number>();
  for (const row of rows) {
    if (row.id) ids.set(row.id, (ids.get(row.id) ?? 0) + 1);
    for (const name of new Set(namesOf(row))) names.set(name, (names.get(name) ?? 0) + 1);
  }
  const problems = new Map<number, string>();
  for (const row of rows) {
    const shared = namesOf(row).find((name) => names.get(name)! > 1);
    const problem = !row.term.trim()
      ? 'ต้องมีคำศัพท์'
      : row.id && !ID.test(row.id)
        ? 'id ใช้ได้เฉพาะ a-z, 0-9 และ - เช่น stack-canary หรือเว้นว่างไว้ให้ตั้งให้เอง'
        : row.id && ids.get(row.id)! > 1
          ? `id "${row.id}" ซ้ำกับคำอื่น`
          : shared
            ? `"${shared}" เป็นชื่อของคำอื่นด้วย ให้เหลือที่เดียว`
            : !row.short.trim()
              ? 'ต้องมีความหมาย'
              : '';
    if (problem) problems.set(row.key, problem);
  }
  return problems;
}

export function GlossaryPanel(props: {
  active: boolean;
  entries: ListedEntry[];
  /** What else in the editor is not saved yet: a save here reloads the page, which would drop it. */
  unsavedElsewhere: string;
  notify: Notify;
  onSaved: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const { active, entries, unsavedElsewhere, notify, onSaved, onDirty } = props;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [file, setFile] = useState<Pick<GlossaryFile, 'rev' | 'used'>>({ rev: '', used: {} });
  const [filter, setFilter] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const nextKey = useRef(0);

  const show = (data: GlossaryFile) => {
    setRows(data.terms.map((t) => ({ key: nextKey.current++, id: t.id, term: t.term, aliases: t.aliases.join(', '), short: t.short, link: t.link ?? '' })));
    setFile({ rev: data.rev, used: data.used });
    setDirty(false);
  };
  useEffect(() => {
    api<GlossaryFile>('/glossary').then(show, (e: Error) => notify(e.message, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notify]);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const problems = useMemo(() => problemsOf(rows ?? []), [rows]);
  // Where a term can send the reader for the long explanation.
  const pages = useMemo(
    () => entries.filter((e) => e.frontmatter.draft !== true).map((e) => ({ url: e.url, title: String(e.frontmatter.title ?? e.id) })),
    [entries],
  );

  const save = async () => {
    if (!rows || !dirty || saving) return;
    if (problems.size) return notify(`แก้ ${problems.size} คำที่มีข้อความสีแดงก่อนบันทึก`, true);
    // Every lesson is rendered again with the new terms, for which the dev server restarts and this page reloads.
    if (unsavedElsewhere && !confirm(`บันทึกอภิธานศัพท์แล้วหน้านี้จะโหลดใหม่ และ ${unsavedElsewhere} ยังไม่ได้บันทึก จะบันทึกอภิธานศัพท์เลยไหม?`)) return;
    setSaving(true);
    try {
      const terms = rows.map((r) => ({
        id: r.id,
        term: r.term,
        aliases: aliasesOf(r.aliases),
        short: r.short,
        link: r.link,
      }));
      show(await api<GlossaryFile>('/glossary', json('PUT', { terms, rev: file.rev })));
      onSaved();
      notify('บันทึกอภิธานศัพท์แล้ว หน้านี้จะโหลดใหม่ครู่หนึ่งเพื่อให้ทุกบทใช้คำชุดใหม่');
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setSaving(false);
    }
  };
  useSaveShortcut(active, save);

  if (!rows) return <div className={`mx-auto w-full max-w-3xl p-4 sm:p-6 ${active ? '' : 'hidden'}`}>กำลังโหลด…</div>;

  const change = (next: Row[]) => {
    setRows(next);
    setDirty(true);
  };
  const edit = (key: number, patch: Partial<Row>) => change(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const remove = (row: Row) => {
    const used = file.used[row.id] ?? [];
    const warn = used.length ? `\nยังมี [[${row.id}]] อยู่ใน ${used.length} ไฟล์ ซึ่งจะกลายเป็นคำที่ไม่มีความหมาย:\n${used.join('\n')}` : '';
    if (!row.isNew && !confirm(`ลบคำว่า ${row.term} ?${warn}`)) return;
    change(rows.filter((r) => r.key !== row.key));
  };
  const add = () => {
    setFilter('');
    change([{ key: nextKey.current++, id: '', term: '', aliases: '', short: '', link: '', isNew: true }, ...rows]);
  };

  const query = nameKey(filter);
  const shown = query ? rows.filter((r) => [r.id, r.term, r.aliases, r.short].some((part) => part.toLowerCase().includes(query))) : rows;

  return (
    // Stays mounted while another tab shows, so unsaved edits survive a look elsewhere.
    <div className={`flex-1 overflow-y-auto ${active ? '' : 'hidden'}`}>
      <div className="mx-auto w-full max-w-3xl space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xl font-bold">อภิธานศัพท์</p>
            <p className="text-sm text-muted">
              {rows.length} คำ · โชว์ที่ <a href="/glossary/" target="_blank" rel="noreferrer" className="underline underline-offset-4">/glossary/</a> และตอนชี้คำในบทความ (เก็บใน src/content/glossary.yaml)
            </p>
          </div>
          <div className="flex gap-2">
            <button className="btn-ghost border border-line" onClick={add}>
              <Plus size={16} /> เพิ่มคำ
            </button>
            <button className="btn-primary" onClick={save} disabled={!dirty || saving}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} บันทึก
            </button>
          </div>
        </div>
        <input
          type="search"
          className={inputCls}
          placeholder="กรองคำ เช่น canary"
          aria-label="กรองคำ"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <p className="text-xs text-muted">
          คำและชื่ออื่นจะถูกหาในบทความเอง (เฉพาะที่เจอครั้งแรกของหน้า) ไม่ว่าจะพิมพ์ตัวเล็กตัวใหญ่ เว้นวรรค ใส่ขีด หรือเติม s, ed, ing เช่น <code>Buffer-Overflows</code> ก็เจอ ส่วนคำที่พิมพ์ต่างออกไปจริง ๆ ให้ใส่เป็นชื่ออื่น ในความหมายใช้ <code>`code`</code> และ <code>[ข้อความ](ลิงก์)</code> ได้
        </p>
        {shown.length === 0 && <p className="text-sm text-muted">ไม่มีคำที่ตรงกับที่พิมพ์</p>}
        <ul className="space-y-3">
          {shown.map((row) => {
            const used = file.used[row.id]?.length ?? 0;
            const problem = problems.get(row.key);
            return (
              <li key={row.key} className={`card space-y-2 p-3 ${problem ? '!border-red-500/60' : ''}`} data-term={row.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    className={`${inputCls} !w-auto min-w-40 flex-1 font-bold`}
                    placeholder="คำศัพท์ เช่น stack canary"
                    aria-label="คำศัพท์"
                    autoFocus={row.isNew && !row.term}
                    value={row.term}
                    onChange={(e) => edit(row.key, { term: e.target.value })}
                  />
                  <input
                    className={`${inputCls} !w-44 font-mono disabled:opacity-60`}
                    placeholder="id (ตั้งให้เอง)"
                    aria-label="id"
                    title={row.isNew ? 'ใช้ใน [[id]] และ /glossary/#id เว้นว่างไว้ได้ จะตั้งจากคำศัพท์ให้ตอนบันทึก' : 'เปลี่ยนไม่ได้: มีหน้าที่อ้างถึง id นี้อยู่ ถ้าต้องการชื่อใหม่ให้เพิ่มคำใหม่แล้วลบคำนี้'}
                    disabled={!row.isNew}
                    value={row.id}
                    onChange={(e) => edit(row.key, { id: e.target.value })}
                  />
                  {used > 0 && (
                    <span className="chip shrink-0" title={file.used[row.id].join('\n')}>
                      [[…]] ใน {used} ไฟล์
                    </span>
                  )}
                  <button className="icon-btn !size-8 shrink-0 hover:!text-red-500" aria-label={`ลบ ${row.term || 'คำนี้'}`} title="ลบคำนี้" onClick={() => remove(row)}>
                    <Trash2 size={15} />
                  </button>
                </div>
                <input
                  className={inputCls}
                  placeholder="ชื่ออื่นที่หมายถึงสิ่งเดียวกัน คั่นด้วย , เช่น BOF, stack overflow, ล้น buffer (ไม่ใส่ก็ได้)"
                  aria-label="ชื่ออื่น"
                  value={row.aliases}
                  onChange={(e) => edit(row.key, { aliases: e.target.value })}
                />
                <textarea
                  className={inputCls}
                  rows={2}
                  placeholder="ความหมายสั้น ๆ หนึ่งถึงสองประโยค"
                  aria-label="ความหมาย"
                  value={row.short}
                  onChange={(e) => edit(row.key, { short: e.target.value })}
                />
                {/[`[]/.test(row.short) && (
                  <p className="rounded-lg border border-line bg-page px-3 py-2 text-sm">
                    {inline(row.short).map((node, i) =>
                      node.tagName === 'code' ? (
                        <code key={i} className="rounded bg-primary-soft px-1 font-mono text-[0.9em] text-primary-strong">{textOf(node)}</code>
                      ) : node.tagName === 'a' ? (
                        <a key={i} href={String(node.properties?.href)} target="_blank" rel="noreferrer" className="text-primary-strong underline underline-offset-4">{textOf(node)}</a>
                      ) : (
                        node.value
                      ),
                    )}
                  </p>
                )}
                <input
                  className={`${inputCls} font-mono`}
                  placeholder="/pwnbook/... บทที่อธิบายคำนี้ละเอียด (ไม่ใส่ก็ได้)"
                  aria-label="ลิงก์ไปบทที่อธิบาย"
                  list="glossary-pages"
                  value={row.link}
                  onChange={(e) => edit(row.key, { link: e.target.value })}
                />
                {problem && <p className={`text-xs ${errorText}`}>{problem}</p>}
              </li>
            );
          })}
        </ul>
        <datalist id="glossary-pages">
          {pages.map((p) => (
            <option key={p.url} value={p.url}>
              {p.title}
            </option>
          ))}
        </datalist>
      </div>
    </div>
  );
}
