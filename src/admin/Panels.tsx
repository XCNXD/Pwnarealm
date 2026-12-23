import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArchiveRestore, Copy, GripVertical, ImagePlus, Loader2, Plus, Save, Trash2, Upload } from 'lucide-react';
import type { Settings } from '../site.config';
import { resolveSocial, SOCIAL_ICONS } from '../lib/socials';
import {
  api,
  errorText,
  Field,
  fmtSize,
  IMAGE,
  inputCls,
  isImageFile,
  json,
  moveItem,
  pickFiles,
  toSlug,
  useSaveShortcut,
  type ListedEntry,
  type MediaFile,
  type Notify,
  type SectionDef,
  type TrashItem,
} from './shared';

const panel = 'mx-auto w-full max-w-3xl space-y-4 p-4 sm:p-6';
// A text input inside a wrapping row: shares the row instead of taking a whole line as `inputCls` alone would.
const rowInput = `${inputCls} !w-auto min-w-40 flex-1`;
const box = 'card space-y-3 p-5';

// Uploads that belong to no entry (avatar, files added from the media tab) go to the `site` folder.
async function uploadSiteFile(file: File) {
  const q = new URLSearchParams({ kind: isImageFile(file) ? 'image' : 'file', dir: 'site', name: file.name });
  return api<{ url: string; name: string }>(`/upload?${q}`, { method: 'POST', body: file });
}

const ICON_OPTIONS = Object.entries(SOCIAL_ICONS)
  .map(([name, icon]) => ({ name, label: icon.label }))
  .sort((a, b) => a.label.localeCompare(b.label));

/* ----------------------------------------------------------------------------
 * Site settings (src/settings.json)
 * ------------------------------------------------------------------------- */

function socialProblem(href: string) {
  const url = URL.canParse(href) ? new URL(href) : null;
  if (url?.protocol === 'https:' || url?.protocol === 'http:') return '';
  if (url?.protocol === 'mailto:' && url.pathname.includes('@')) return '';
  return href.trim() === '' || href.trim() === 'https://' ? 'ยังไม่ได้ใส่ลิงก์ ใส่ให้ครบหรือลบแถวนี้' : 'ต้องเป็น https://... หรือ mailto:you@example.com';
}

/** Values the site would publish broken. settings.json has no schema of its own to catch them. */
function settingsProblems(s: Settings) {
  return {
    links: s.author.links.map((l) => socialProblem(l.href)),
    // `//host` is a link to another site, not a page of this one.
    nav: s.nav.map((n) => (/^(?:\/(?!\/)|https:\/\/.)/.test(n.href) ? '' : 'ต้องขึ้นต้นด้วย / (หน้าในเว็บ) หรือ https://')),
    // ArticleExtras builds the "edit this page" link as `${repo}/edit/...`.
    repo: /(?:\/|\.git)$/.test(s.repo.trim()) ? 'ต้องไม่ลงท้ายด้วย / หรือ .git ไม่งั้นลิงก์แก้ไขหน้าบนเว็บจะพัง' : '',
  };
}

export function SettingsPanel(props: { active: boolean; notify: Notify; onSaved: () => void; onDirty: (dirty: boolean) => void }) {
  const { active, notify, onSaved, onDirty } = props;
  const [s, setS] = useState<Settings | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<Settings>('/settings').then(setS, (e: Error) => notify(e.message, true));
  }, [notify]);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const problems = s && settingsProblems(s);

  const save = async () => {
    if (!s || !problems || !dirty || saving) return;
    if (problems.repo || problems.links.some(Boolean) || problems.nav.some(Boolean)) return notify('แก้ช่องที่มีข้อความสีแดงก่อนบันทึก', true);
    setSaving(true);
    try {
      await api('/settings', json('PUT', s));
      setDirty(false);
      onSaved();
      notify('บันทึกการตั้งค่าแล้ว');
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setSaving(false);
    }
  };
  useSaveShortcut(active, save);

  if (!s || !problems) return <div className={`${panel} ${active ? '' : 'hidden'}`}>กำลังโหลด…</div>;

  const set = (patch: Partial<Settings>) => {
    setS({ ...s, ...patch });
    setDirty(true);
  };
  const setAuthor = (patch: Partial<Settings['author']>) => set({ author: { ...s.author, ...patch } });

  return (
    // Stays mounted while another tab shows, so unsaved edits survive a look elsewhere.
    <div className={`flex-1 overflow-y-auto ${active ? '' : 'hidden'}`}>
      <div className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xl font-bold">ตั้งค่าเว็บ</p>
            <p className="text-sm text-muted">ชื่อเว็บ คำโปรย โปรไฟล์ และเมนู (เก็บใน src/settings.json)</p>
          </div>
          <button className="btn-primary" onClick={save} disabled={!dirty || saving}>
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} บันทึก
          </button>
        </div>

        <div className={box}>
          <p className="font-bold">ข้อความหลัก</p>
          <Field label="ชื่อเว็บ">
            <input className={inputCls} value={s.title} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field label="คำโปรย (ใต้ชื่อเว็บหน้าแรก และต่อท้ายชื่อบนแท็บ)">
            <input className={inputCls} value={s.tagline} onChange={(e) => set({ tagline: e.target.value })} />
          </Field>
          <Field label="คำอธิบายเว็บ (โชว์ใน Google และตอนแชร์ลิงก์)">
            <textarea className={inputCls} rows={2} value={s.description} onChange={(e) => set({ description: e.target.value })} />
          </Field>
          <Field label="บรรทัด terminal เหนือชื่อเว็บ (เว้นว่างเพื่อซ่อน)">
            <input className={`${inputCls} font-mono`} value={s.heroPrompt} onChange={(e) => set({ heroPrompt: e.target.value })} />
          </Field>
          <div className="rounded-lg border border-line bg-page p-3 text-sm">
            <p className="text-xs text-muted">ตัวอย่างบนแท็บ / Google</p>
            <p className="truncate font-semibold text-primary-strong">
              {s.title} | {s.tagline}
            </p>
            <p className="text-muted">{s.description}</p>
          </div>
        </div>

        <div className={box}>
          <p className="font-bold">คำอธิบายของแต่ละหน้า</p>
          <p className="text-xs text-muted">บรรทัดใต้ชื่อหน้า และที่ Google กับตอนแชร์ลิงก์โชว์ของหน้านั้น</p>
          {(
            [
              ['home', 'หน้าแรก (ในกล่อง Pwnbook)'],
              ['pwnbook', 'หน้า Pwnbook'],
              ['blog', 'หน้า Blog'],
              ['glossary', 'หน้าอภิธานศัพท์'],
            ] as const
          ).map(([page, label]) => (
            <Field key={page} label={label}>
              <textarea className={inputCls} rows={2} value={s.pages[page]} onChange={(e) => set({ pages: { ...s.pages, [page]: e.target.value } })} />
            </Field>
          ))}
        </div>

        <div className={box}>
          <p className="font-bold">โปรไฟล์</p>
          <div className="flex items-center gap-4">
            <img src={s.author.avatar} alt="" className="size-20 rounded-xl border border-line object-cover" />
            <button
              className="btn-ghost border border-line"
              onClick={() =>
                pickFiles('image/*', false, async ([file]) => {
                  try {
                    setAuthor({ avatar: (await uploadSiteFile(file)).url });
                  } catch (e) {
                    notify((e as Error).message, true);
                  }
                })
              }
            >
              <ImagePlus size={16} /> เปลี่ยนรูป
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="ชื่อ">
              <input className={inputCls} value={s.author.name} onChange={(e) => setAuthor({ name: e.target.value })} />
            </Field>
            <Field label="Bio สั้น ๆ">
              <input className={inputCls} value={s.author.bio} onChange={(e) => setAuthor({ bio: e.target.value })} />
            </Field>
          </div>
          <p className="text-xs font-bold text-muted">
            ลิงก์โซเชียล · วางลิงก์แล้วไอคอนจะเลือกให้เองจากเว็บนั้น อีเมลใช้ mailto:you@example.com · ลากเพื่อเรียง
          </p>
          <DragList
            items={s.author.links}
            onReorder={(links) => setAuthor({ links })}
            render={(l, i) => {
              const edit = (patch: Partial<typeof l>) =>
                setAuthor({ links: s.author.links.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              const shown = resolveSocial(l);
              return (
                <>
                  <span className="icon-btn !size-8 shrink-0 bg-primary-soft" title={shown.label}>
                    <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden="true">
                      <path d={shown.path} />
                    </svg>
                  </span>
                  <input className={`${inputCls} !w-32`} placeholder={shown.label} aria-label="ชื่อลิงก์" value={l.label} onChange={(e) => edit({ label: e.target.value })} />
                  <input
                    className={`${rowInput} font-mono`}
                    aria-label="ที่อยู่ลิงก์"
                    aria-invalid={Boolean(problems.links[i])}
                    value={l.href}
                    onChange={(e) => edit({ href: e.target.value })}
                  />
                  <select className={`${inputCls} !w-36`} value={l.icon in SOCIAL_ICONS ? l.icon : 'auto'} onChange={(e) => edit({ icon: e.target.value })}>
                    <option value="auto">อัตโนมัติ</option>
                    {ICON_OPTIONS.map((o) => (
                      <option key={o.name} value={o.name}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <button className="icon-btn !size-8 shrink-0" aria-label="ลบลิงก์" onClick={() => setAuthor({ links: s.author.links.filter((_, j) => j !== i) })}>
                    <Trash2 size={15} />
                  </button>
                  {problems.links[i] && <p className={`basis-full text-xs ${errorText}`}>{problems.links[i]}</p>}
                </>
              );
            }}
          />
          <button
            className="btn-ghost border border-dashed border-line !py-1"
            onClick={() => setAuthor({ links: [...s.author.links, { label: '', href: 'https://', icon: 'auto' }] })}
          >
            <Plus size={15} /> เพิ่มลิงก์
          </button>
        </div>

        <div className={box}>
          <p className="font-bold">เมนูด้านบน</p>
          <p className="text-xs text-muted">ลากเพื่อเรียงลำดับ</p>
          <DragList
            items={s.nav}
            onReorder={(nav) => set({ nav })}
            render={(item, i) => (
              <>
                <input
                  className={`${inputCls} !w-40`}
                  aria-label="ชื่อเมนู"
                  value={item.label}
                  onChange={(e) => set({ nav: s.nav.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })}
                />
                <input
                  className={`${rowInput} font-mono`}
                  aria-label="ลิงก์ของเมนู"
                  aria-invalid={Boolean(problems.nav[i])}
                  value={item.href}
                  onChange={(e) => set({ nav: s.nav.map((x, j) => (j === i ? { ...x, href: e.target.value } : x)) })}
                />
                <button className="icon-btn !size-8 shrink-0" aria-label="ลบเมนู" onClick={() => set({ nav: s.nav.filter((_, j) => j !== i) })}>
                  <Trash2 size={15} />
                </button>
                {problems.nav[i] && <p className={`basis-full text-xs ${errorText}`}>{problems.nav[i]}</p>}
              </>
            )}
          />
          <button className="btn-ghost border border-dashed border-line !py-1" onClick={() => set({ nav: [...s.nav, { label: 'ใหม่', href: '/' }] })}>
            <Plus size={15} /> เพิ่มเมนู
          </button>
        </div>

        <div className={box}>
          <p className="font-bold">ธีมและ GitHub</p>
          <Field label={`สีธีมเริ่มต้น (hue ${s.defaultHue})`}>
            <input
              type="range"
              min={0}
              max={360}
              step={5}
              value={s.defaultHue}
              onChange={(e) => set({ defaultHue: Number(e.target.value) })}
              className="h-5 w-full cursor-pointer appearance-none rounded-lg"
              style={{
                background:
                  'linear-gradient(to right,oklch(.75 .13 0),oklch(.75 .13 60),oklch(.75 .13 120),oklch(.75 .13 180),oklch(.75 .13 240),oklch(.75 .13 300),oklch(.75 .13 360))',
              }}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
            <Field label="GitHub repo (ใช้ทำลิงก์แก้ไขหน้านี้)" error={problems.repo}>
              <input className={`${inputCls} font-mono`} aria-invalid={Boolean(problems.repo)} value={s.repo} onChange={(e) => set({ repo: e.target.value })} />
            </Field>
            <Field label="Branch">
              <input className={`${inputCls} font-mono`} value={s.branch} onChange={(e) => set({ branch: e.target.value })} />
            </Field>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Vertical list whose rows are reordered by dragging the grip. */
function DragList<T>(props: { items: T[]; onReorder: (items: T[]) => void; render: (item: T, index: number) => ReactNode }) {
  const { items, onReorder, render } = props;
  const [from, setFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  return (
    <ul className="space-y-1.5">
      {items.map((item, i) => (
        <li
          key={i}
          onDragOver={(e) => {
            if (from === null) return;
            e.preventDefault();
            setOver(i);
          }}
          onDrop={() => {
            if (from !== null && from !== i) onReorder(moveItem(items, from, i));
            setFrom(null);
            setOver(null);
          }}
          className={`flex flex-wrap items-center gap-2 rounded-lg ${over === i && from !== i ? 'outline-2 outline-primary' : ''} ${from === i ? 'opacity-40' : ''}`}
        >
          <span
            draggable
            onDragStart={() => setFrom(i)}
            onDragEnd={() => {
              setFrom(null);
              setOver(null);
            }}
            className="cursor-grab text-muted active:cursor-grabbing"
            title="ลากเพื่อเรียง"
          >
            <GripVertical size={16} />
          </span>
          {render(item, i)}
        </li>
      ))}
    </ul>
  );
}

/* ----------------------------------------------------------------------------
 * Sections (src/content/sections.yaml)
 * ------------------------------------------------------------------------- */

export function SectionsPanel(props: {
  active: boolean;
  sections: SectionDef[];
  entries: ListedEntry[];
  notify: Notify;
  onSaved: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const { active, entries, notify, onSaved, onDirty } = props;
  // `isNew` marks rows whose id can still be edited: an existing id is a folder name that lessons live in.
  const [rows, setRows] = useState<(SectionDef & { isNew?: boolean })[]>(props.sections);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setRows(props.sections);
  }, [props.sections, dirty]);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries) {
      if (e.kind !== 'lesson') continue;
      const id = e.id.slice(0, e.id.lastIndexOf('/'));
      map.set(id, (map.get(id) ?? 0) + 1);
    }
    return map;
  }, [entries]);

  const change = (next: typeof rows) => {
    setRows(next);
    setDirty(true);
  };
  const edit = (i: number, patch: Partial<SectionDef>) => change(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const save = async () => {
    if (!dirty) return;
    try {
      await api('/sections', json('PUT', { sections: rows.map(({ id, title, description }) => ({ id, title, description })) }));
      setDirty(false);
      onSaved();
      notify('บันทึก sections แล้ว');
    } catch (e) {
      notify((e as Error).message, true);
    }
  };
  useSaveShortcut(active, save);

  return (
    <div className={`flex-1 overflow-y-auto ${active ? '' : 'hidden'}`}>
      <div className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xl font-bold">Sections ของ Pwnbook</p>
            <p className="text-sm text-muted">ลากเพื่อเรียงลำดับ section ที่ยังไม่มีบทจะไม่โชว์บนเว็บ</p>
          </div>
          <button className="btn-primary" onClick={save} disabled={!dirty}>
            <Save size={16} /> บันทึก
          </button>
        </div>
        <DragList
          items={rows}
          onReorder={change}
          render={(row, i) => {
            const count = counts.get(row.id) ?? 0;
            return (
              <div className="card min-w-0 flex-1 space-y-2 p-3">
                <div className="flex items-center gap-2">
                  <input className={`${inputCls} font-bold`} placeholder="ชื่อ section" value={row.title} onChange={(e) => edit(i, { title: e.target.value })} />
                  <span className="chip shrink-0">{count} บท</span>
                  <button
                    className="icon-btn !size-8 shrink-0 hover:!text-red-500 disabled:opacity-30"
                    disabled={count > 0}
                    title={count > 0 ? 'ย้ายหรือลบบทเรียนใน section นี้ก่อน' : 'ลบ section'}
                    onClick={() => change(rows.filter((_, j) => j !== i))}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                <div className="grid gap-2 sm:grid-cols-[14rem_1fr]">
                  <input
                    className={`${inputCls} font-mono ${row.isNew ? '' : 'opacity-60'}`}
                    placeholder="id เช่น userland/heap-based"
                    value={row.id}
                    readOnly={!row.isNew}
                    title={row.isNew ? 'ชื่อโฟลเดอร์และ URL' : 'เปลี่ยน id ไม่ได้หลังสร้างแล้ว (เป็นชื่อโฟลเดอร์และ URL)'}
                    onChange={(e) => edit(i, { id: e.target.value.toLowerCase().replace(/[^a-z0-9/-]/g, '-') })}
                  />
                  <input className={inputCls} placeholder="คำอธิบายสั้น ๆ" value={row.description ?? ''} onChange={(e) => edit(i, { description: e.target.value })} />
                </div>
              </div>
            );
          }}
        />
        <button className="btn-ghost w-full border border-dashed border-line" onClick={() => change([...rows, { id: '', title: '', description: '', isNew: true }])}>
          <Plus size={16} /> เพิ่ม section
        </button>
        {rows.some((r) => r.isNew && !r.id && r.title) && (
          <button className="chip" onClick={() => change(rows.map((r) => (r.isNew && !r.id ? { ...r, id: toSlug(r.title) } : r)))}>
            สร้าง id จากชื่อให้อัตโนมัติ
          </button>
        )}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Media library (public/images, public/downloads)
 * ------------------------------------------------------------------------- */

export function MediaPanel({ notify, onChanged }: { notify: Notify; onChanged: () => void }) {
  const [media, setMedia] = useState<MediaFile[]>([]);
  const [trash, setTrash] = useState<TrashItem[]>([]);
  const [filter, setFilter] = useState('');
  const [onlyUnused, setOnlyUnused] = useState(false);

  const load = () =>
    Promise.all([
      api<{ media: MediaFile[] }>('/media').then((r) => setMedia(r.media)),
      api<{ items: TrashItem[] }>('/trash').then((r) => setTrash(r.items)),
    ]).catch((e: Error) => notify(e.message, true));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = media.filter((m) => m.url.toLowerCase().includes(filter.toLowerCase()) && (!onlyUnused || m.usedBy.length === 0));
  const unused = media.filter((m) => m.usedBy.length === 0);

  const remove = async (m: MediaFile) => {
    const warn = m.usedBy.length ? `\n\nยังถูกใช้อยู่ใน:\n${m.usedBy.join('\n')}` : '';
    if (!confirm(`ลบ ${m.url} ?\nไฟล์จะย้ายไปถังขยะ กู้คืนได้จากท้ายหน้านี้${warn}`)) return;
    try {
      await api(`/media?url=${encodeURIComponent(m.url)}`, { method: 'DELETE' });
      await load();
      onChanged();
    } catch (e) {
      notify((e as Error).message, true);
    }
  };

  // Entries deleted in the editor land here too, so a restore can change the entry list as well.
  const restore = async (item: TrashItem) => {
    try {
      await api('/trash/restore', json('POST', { id: item.id }));
      await load();
      onChanged();
      notify(`กู้คืน ${item.path} แล้ว`);
    } catch (e) {
      notify((e as Error).message, true);
    }
  };

  const upload = () =>
    pickFiles('', true, async (files) => {
      try {
        for (const f of files) await uploadSiteFile(f);
        await load();
        onChanged();
      } catch (e) {
        notify((e as Error).message, true);
      }
    });

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto">
            <p className="text-xl font-bold">ไฟล์และรูป</p>
            <p className="text-sm text-muted">
              {media.length} ไฟล์ · {fmtSize(media.reduce((n, m) => n + m.size, 0))} · ไม่ได้ใช้ {unused.length} ไฟล์
            </p>
          </div>
          <input className={`${inputCls} !w-56`} placeholder="ค้นหาไฟล์…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <label className="flex cursor-pointer items-center gap-1.5 text-sm">
            <input type="checkbox" checked={onlyUnused} onChange={(e) => setOnlyUnused(e.target.checked)} /> เฉพาะที่ไม่ได้ใช้
          </label>
          <button className="btn-primary" onClick={upload}>
            <Upload size={16} /> อัปโหลด
          </button>
        </div>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {shown.map((m) => (
            <li key={m.url} className="card group overflow-hidden">
              <a href={m.url} target="_blank" rel="noreferrer" className="flex aspect-video items-center justify-center bg-page">
                {IMAGE.test(m.url) ? (
                  <img src={m.url} alt="" loading="lazy" className="size-full object-contain" />
                ) : (
                  <span className="font-mono text-xs text-muted">{m.url.split('.').pop()?.toUpperCase()}</span>
                )}
              </a>
              <div className="space-y-1 p-2">
                <p className="truncate font-mono text-xs" title={m.url}>
                  {m.url.split('/').pop()}
                </p>
                <div className="flex items-center gap-1 text-xs text-muted">
                  <span>{fmtSize(m.size)}</span>
                  <span className={`ml-1 rounded px-1 ${m.usedBy.length ? '' : 'bg-amber-500/20 text-amber-500'}`} title={m.usedBy.join('\n')}>
                    {m.usedBy.length ? `ใช้ ${m.usedBy.length} ที่` : 'ไม่ได้ใช้'}
                  </span>
                  <button
                    className="icon-btn ml-auto !size-7"
                    title="คัดลอก Markdown"
                    onClick={() => {
                      navigator.clipboard.writeText(IMAGE.test(m.url) ? `![](${m.url})` : `[${m.url.split('/').pop()}](${m.url})`);
                      notify('คัดลอกแล้ว วางในบทความได้เลย');
                    }}
                  >
                    <Copy size={13} />
                  </button>
                  <button className="icon-btn !size-7 hover:!text-red-500" title="ลบ" onClick={() => remove(m)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <details className="card p-4">
          <summary className="cursor-pointer font-bold">ถังขยะ ({trash.length})</summary>
          <p className="mt-1 text-xs text-muted">
            บทความและไฟล์ที่ลบ กับเวอร์ชันบนดิสก์ที่ถูกบันทึกทับ เก็บไว้ในเครื่องนี้ 100 รายการล่าสุด ไม่ถูกส่งขึ้น GitHub
          </p>
          <ul className="mt-2 divide-y divide-line">
            {trash.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                <span className="min-w-0 flex-1 basis-48 font-mono text-xs break-all">{t.path}</span>
                <span className="shrink-0 text-xs text-muted">
                  {new Date(t.deletedAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
                <button className="btn-ghost shrink-0 border border-line !py-1" onClick={() => restore(t)}>
                  <ArchiveRestore size={15} /> กู้คืน
                </button>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </div>
  );
}
