import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, GitBranch, Loader2, RefreshCw, Rocket } from 'lucide-react';
import {
  api,
  ApiError,
  errorText,
  Field,
  inputCls,
  json,
  Modal,
  warnText,
  type GitChange,
  type GitState,
  type Notify,
  type OpenProblem,
  type Problem,
  type ProblemFile,
} from './shared';

const isError = (p: Problem) => p.level === 'error';

/** Problems grouped by file; a click opens the file at the problem. */
function ProblemFiles({ files, onOpen }: { files: ProblemFile[]; onOpen: OpenProblem }) {
  return (
    <ul className="space-y-2">
      {files.map((f) => (
        <li key={f.path} className="rounded-lg border border-line bg-page p-2">
          <button className="flex w-full flex-wrap items-baseline gap-x-2 rounded-md px-1 text-left hover:bg-primary-soft" onClick={() => onOpen(f)}>
            <span className="text-sm font-bold">{f.title || f.path}</span>
            <span className="min-w-0 font-mono text-xs break-all text-muted">{f.path}</span>
          </button>
          <ul>
            {f.problems.map((p, i) => {
              const at = p.line !== undefined ? `บรรทัด ${p.line}` : p.field;
              return (
                <li key={i}>
                  <button className="flex w-full items-baseline gap-2 rounded-md px-1 py-0.5 text-left text-xs hover:bg-primary-soft" onClick={() => onOpen(f, p)}>
                    <span className={`shrink-0 font-bold ${isError(p) ? errorText : warnText}`}>{isError(p) ? 'ผิด' : 'เตือน'}</span>
                    {at && <span className="shrink-0 font-mono text-muted">{at}</span>}
                    <span className="min-w-0 break-words">{p.message}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/* ----------------------------------------------------------------------------
 * Whole-site check (GET /problems)
 * ------------------------------------------------------------------------- */

export function ProblemsPanel({ notify, onOpen }: { notify: Notify; onOpen: OpenProblem }) {
  const [files, setFiles] = useState<ProblemFile[] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setBusy(true);
    api<{ files: ProblemFile[] }>('/problems')
      .then(
        (r) => setFiles(r.files.filter((f) => f.problems.length > 0)),
        (e: Error) => notify(e.message, true),
      )
      .finally(() => setBusy(false));
  }, [notify]);
  useEffect(load, [load]);

  const all = (files ?? []).flatMap((f) => f.problems);
  const errors = all.filter(isError).length;
  // Files that break the build come first.
  const sorted = [...(files ?? [])].sort((a, b) => Number(b.problems.some(isError)) - Number(a.problems.some(isError)));

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xl font-bold">ตรวจทั้งเว็บ</p>
            <p className="text-sm text-muted">
              ตรวจ frontmatter และลิงก์ของทุกไฟล์ที่บันทึกแล้ว
              {files && ` · ผิด ${errors} จุด · เตือน ${all.length - errors} จุด`}
            </p>
          </div>
          <button className="btn-ghost border border-line" onClick={load} disabled={busy}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />} ตรวจใหม่
          </button>
        </div>
        {!files ? (
          <p className="text-muted">{busy ? 'กำลังตรวจ…' : 'ตรวจไม่สำเร็จ กดตรวจใหม่'}</p>
        ) : files.length === 0 ? (
          <p className="card p-5 text-muted">ไม่พบปัญหา</p>
        ) : (
          <>
            <p className="text-xs text-muted">"ผิด" ทำให้ build พัง ต้องแก้ก่อน publish · "เตือน" คือลิงก์หรือรูปที่จะใช้ไม่ได้บนเว็บจริง · กดเพื่อเปิดไฟล์ตรงจุดนั้น</p>
            <ProblemFiles files={sorted} onOpen={onOpen} />
          </>
        )}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Publish
 * ------------------------------------------------------------------------- */

const diffLine = (line: string) =>
  /^(?:diff |index |--- |\+\+\+ |new file|deleted file|similarity|rename )/.test(line)
    ? 'text-muted'
    : line.startsWith('@@')
      ? 'text-primary-strong'
      : line.startsWith('+')
        ? 'text-green-700 dark:text-green-400'
        : line.startsWith('-')
          ? errorText
          : '';

/** One changed file's diff, fetched when its row is first opened. */
function Diff({ path }: { path: string }) {
  const [state, setState] = useState<{ diff: string; truncated?: boolean } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<{ diff: string; truncated?: boolean }>(`/git/diff?path=${encodeURIComponent(path)}`).then(setState, (e: Error) => setError(e.message));
  }, [path]);

  if (error) return <p className={`px-1 py-1 font-sans ${errorText}`}>{error}</p>;
  if (!state) return <p className="px-1 py-1 font-sans text-muted">กำลังโหลด…</p>;
  if (!state.diff.trim()) return <p className="px-1 py-1 font-sans text-muted">ไม่มี diff ให้ดู (ไฟล์ binary หรือไม่มีข้อความที่ต่าง)</p>;
  return (
    // Focusable so a long diff can be scrolled from the keyboard.
    <pre tabIndex={0} className="my-1 max-h-72 overflow-auto rounded-md border border-line bg-card p-2 leading-5">
      {state.diff.split('\n').map((line, i) => (
        <span key={i} className={`block ${diffLine(line)}`}>
          {line || ' '}
        </span>
      ))}
      {state.truncated && <span className="block font-sans text-muted">… diff ยาวเกิน ตัดไว้แค่นี้</span>}
    </pre>
  );
}

function ChangeRow({ change }: { change: GitChange }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer rounded-md px-1 break-all hover:bg-primary-soft">
          <span className="inline-block w-6 font-bold text-primary-strong">{change.code}</span>
          {change.path}
        </summary>
        {open && <Diff path={change.path} />}
      </details>
    </li>
  );
}

interface Published {
  branch: string;
  /** False when the push went to a branch the live site is not built from. */
  live: boolean;
  /** The content went up, but something else in the working tree needs the author's attention. */
  warning?: string;
  log?: string;
}

export function PublishDialog(props: {
  git: GitState | null;
  /** What still has unsaved edits, '' when everything is on disk. */
  unsaved: string;
  onClose: () => void;
  /** Re-read git state; `fetch` asks the remote first so `behind` is current. */
  onRefresh: (fetch?: boolean) => Promise<void>;
  onOpen: OpenProblem;
}) {
  const { git, unsaved, onClose, onRefresh, onOpen } = props;
  const [message, setMessage] = useState('Update content');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [done, setDone] = useState<Published | null>(null);
  const [error, setError] = useState('');
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [files, setFiles] = useState<ProblemFile[]>([]);
  const [ignore, setIgnore] = useState(false);

  useEffect(() => {
    onRefresh(true).finally(() => setLoading(false));
    // The server checks again on publish, so a failed check here only hides the preview of it.
    api<{ files: ProblemFile[] }>('/problems').then(
      (r) => setFiles(r.files),
      () => {},
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changes = git?.changes ?? [];
  const ahead = git?.ahead ?? 0;
  const pushOnly = changes.length === 0 && ahead > 0;
  const broken = files
    .map((f) => ({ ...f, problems: f.problems.filter(isError) }))
    .filter((f) => f.problems.length > 0);
  const warnings = files.flatMap((f) => f.problems).filter((p) => !isError(p)).length;
  const offBranch = git !== null && git.branch !== git.expectedBranch;

  const publish = async () => {
    setBusy(true);
    setError('');
    setConflicts([]);
    try {
      setDone(await api<Published>('/publish', json('POST', { message, ...(ignore && { ignoreProblems: true }) })));
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ApiError && Array.isArray(e.files)) {
        if (e.code === 'problems') setFiles(e.files as ProblemFile[]);
        if (e.code === 'conflict') setConflicts(e.files as string[]);
      }
    } finally {
      // A rejected push leaves its commit behind, so the counts move even on failure.
      await onRefresh();
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Modal title="Publish ขึ้นเว็บ" onClose={onClose}>
        <div className="space-y-3">
          <p className={`flex items-start gap-2 font-bold ${done.live ? 'text-green-700 dark:text-green-400' : warnText}`}>
            <Check size={18} className="mt-1 shrink-0" />
            {done.live
              ? 'ส่งขึ้น GitHub แล้ว Cloudflare จะ build และอัปเดตเว็บภายในประมาณ 1 นาที'
              : `ส่งขึ้น branch ${done.branch} แล้ว เว็บจริงยังไม่เปลี่ยนจนกว่าจะ merge เข้า ${git?.expectedBranch ?? 'branch หลัก'}`}
          </p>
          {done.warning && <p className={`rounded-lg bg-amber-500/10 px-3 py-2 text-sm whitespace-pre-wrap ${warnText}`}>{done.warning}</p>}
          {done.log && <pre className="max-h-60 overflow-auto rounded-lg bg-page p-3 text-xs">{done.log}</pre>}
          <div className="flex justify-end">
            <button className="btn-primary" onClick={onClose}>
              ปิด
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Publish ขึ้นเว็บ" onClose={onClose} width="max-w-2xl">
      <div className="space-y-4">
        {git ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="flex items-center gap-1 font-mono font-bold">
              <GitBranch size={15} /> {git.branch}
            </span>
            {ahead > 0 && (
              <span className="flex items-center gap-0.5 text-muted">
                <ArrowUp size={14} /> {ahead} commit ยังไม่ได้ push
              </span>
            )}
            {git.behind > 0 && (
              <span className="flex items-center gap-0.5 text-muted">
                <ArrowDown size={14} /> GitHub ใหม่กว่า {git.behind} commit จะดึงมารวมก่อน push
              </span>
            )}
            {loading && <Loader2 size={14} className="animate-spin text-muted" />}
          </p>
        ) : (
          <p className="text-sm text-muted">{loading ? 'กำลังอ่านสถานะ git…' : 'อ่านสถานะ git ไม่ได้'}</p>
        )}
        {offBranch && (
          <p className={`rounded-lg bg-amber-500/10 px-3 py-2 text-sm ${warnText}`}>
            ตอนนี้อยู่บน branch {git.branch} แต่เว็บจริง build จาก {git.expectedBranch} publish แล้วเว็บจริงจะยังไม่เปลี่ยน
          </p>
        )}
        {unsaved && <p className={`rounded-lg bg-amber-500/10 px-3 py-2 text-sm ${warnText}`}>ยังไม่ได้บันทึก: {unsaved} บันทึกก่อน publish</p>}

        {changes.length > 0 ? (
          <ul className="max-h-[40vh] space-y-0.5 overflow-auto rounded-lg bg-page p-3 font-mono text-xs">
            {changes.map((c) => (
              <ChangeRow key={c.path} change={c} />
            ))}
          </ul>
        ) : (
          <p className="text-muted">{pushOnly ? 'ไม่มีไฟล์ที่แก้เพิ่ม เหลือแค่ push commit ที่ค้างอยู่ในเครื่อง' : 'ไม่มีอะไรเปลี่ยนแปลง'}</p>
        )}

        {broken.length > 0 && (
          <div className="space-y-2 rounded-lg bg-red-500/10 p-3">
            <p className={`text-sm font-bold ${errorText}`}>มี {broken.length} ไฟล์ที่จะทำให้ build พัง กดเพื่อเปิดไปแก้</p>
            <ProblemFiles files={broken} onOpen={onOpen} />
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={ignore} onChange={(e) => setIgnore(e.target.checked)} />
              Publish ทั้งที่ยังไม่แก้ (เว็บจะไม่อัปเดตจนกว่า build ผ่าน)
            </label>
          </div>
        )}
        {warnings > 0 && <p className="text-xs text-muted">มีคำเตือนอีก {warnings} จุด ดูได้ที่แท็บ ตรวจทั้งเว็บ</p>}

        {changes.length > 0 && (
          <Field label="ข้อความ commit (สรุปว่าแก้อะไร)">
            <input className={inputCls} value={message} onChange={(e) => setMessage(e.target.value)} />
          </Field>
        )}
        <p className="text-xs text-muted">บทความที่ยังติ๊ก Draft อยู่จะถูกส่งขึ้น GitHub แต่ยังไม่โชว์บนเว็บ</p>
        {error && (
          <div className={`space-y-1 rounded-lg bg-red-500/10 p-3 text-xs ${errorText}`}>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap">{error}</pre>
            {conflicts.length > 0 && (
              <>
                <ul className="list-inside list-disc font-mono">
                  {conflicts.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
                <p>commit ยังอยู่ในเครื่อง ไม่มีอะไรหาย แก้ไฟล์ที่ชนกันให้ตรงกับบน GitHub (หรือ git pull --rebase ใน terminal) แล้วกด Push อีกครั้ง</p>
              </>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            ยกเลิก
          </button>
          <button
            className="btn-primary"
            onClick={publish}
            disabled={busy || loading || unsaved !== '' || (changes.length === 0 && !pushOnly) || (changes.length > 0 && !message.trim()) || (broken.length > 0 && !ignore)}
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Rocket size={16} />} {pushOnly ? 'Push' : 'Publish'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
