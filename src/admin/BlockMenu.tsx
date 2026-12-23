import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Blocks, ChevronDown, WandSparkles, type LucideIcon } from 'lucide-react';

import { BLOCKS, type BlockTemplate } from './templates';

/** Space, in px, between the menu and the toolbar, and between the menu and the edge of what is visible. */
const GAP = 4;
const EDGE = 8;
const MAX_HEIGHT = 640;

/**
 * Open the menu under the toolbar, or over it when it does not fit there and more of the editor
 * is visible above, and never taller than that room: the toolbar can be anywhere in the window,
 * at the very bottom while the metadata form is open.
 */
function place(menu: HTMLElement) {
  const bar = menu.offsetParent!.getBoundingClientRect();
  let top = 0;
  let bottom = window.innerHeight;
  for (let parent = menu.parentElement; parent; parent = parent.parentElement) {
    if (getComputedStyle(parent).overflowY === 'visible') continue;
    const box = parent.getBoundingClientRect();
    top = Math.max(top, box.top);
    bottom = Math.min(bottom, box.bottom);
  }
  const below = bottom - bar.bottom - GAP - EDGE;
  const above = bar.top - top - GAP - EDGE;
  const up = below < menu.scrollHeight && above > below;
  menu.style.top = up ? 'auto' : '100%';
  menu.style.bottom = up ? '100%' : 'auto';
  menu.style.maxHeight = `${Math.min(up ? above : below, MAX_HEIGHT)}px`;
}

/**
 * The "Block" button of the editor toolbar. Its menu lists every teaching block and, last,
 * the action that turns the selected terminal text into one.
 *
 * The menu is positioned against the toolbar, not the button, so it stays inside the editor
 * however the toolbar wraps.
 */
export function BlockMenu(props: { onInsert: (template: BlockTemplate) => void; onConvert: () => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  // Before paint, and placed before focusing: focusing an item scrolls it into view, which must
  // only ever scroll the menu, not the page.
  useLayoutEffect(() => {
    if (!open) return;
    place(menu.current!);
    menu.current!.querySelector<HTMLElement>('[role=menuitem]')!.focus();
    const outside = (e: PointerEvent) => {
      if (!root.current!.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const onKeyDown = (e: KeyboardEvent) => {
    const items = [...menu.current!.querySelectorAll<HTMLElement>('[role=menuitem]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const moves: Record<string, number | undefined> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 };
    const to = moves[e.key];
    if (e.key === 'Escape') {
      setOpen(false);
      button.current!.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    } else if (to !== undefined) {
      e.preventDefault();
      items[(to + items.length) % items.length].focus();
    }
  };

  const item = (Icon: LucideIcon, label: string, hint: string, run: () => void) => (
    <button
      key={label}
      type="button"
      role="menuitem"
      tabIndex={-1}
      // Hover and keyboard share one highlight: the focused item.
      onMouseEnter={(e) => e.currentTarget.focus()}
      onClick={() => {
        setOpen(false);
        run();
      }}
      className="btn-ghost w-full !justify-start !gap-3 !px-2.5 !py-1.5 text-left outline-none focus:bg-primary-soft focus:text-primary-strong"
    >
      <Icon size={18} className="shrink-0" />
      <span className="min-w-0">
        <span className="block">{label}</span>
        <span className="block truncate text-xs font-normal text-muted">{hint}</span>
      </span>
    </button>
  );

  return (
    <div ref={root}>
      <button
        ref={button}
        type="button"
        title="แทรก block สำเร็จรูป"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) (e.preventDefault(), setOpen(true));
        }}
        className="btn-ghost !h-8 !gap-1 !px-2 !py-0"
      >
        <Blocks size={16} />
        Block
        <ChevronDown size={14} />
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label="แทรก block"
          onKeyDown={onKeyDown}
          className="card absolute inset-x-2 z-20 my-1 max-w-md overflow-y-auto overscroll-contain p-1.5 shadow-xl"
        >
          {BLOCKS.map((t) => item(t.icon, t.label, t.hint, () => props.onInsert(t)))}
          <div role="separator" className="my-1.5 border-t border-line" />
          {item(WandSparkles, 'แปลงข้อความที่เลือก', 'dump จาก gdb, checksec, vmmap, session หรือ tree กลายเป็น block', props.onConvert)}
        </div>
      )}
    </div>
  );
}
