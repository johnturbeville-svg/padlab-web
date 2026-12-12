import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** One line of a pop-up menu (the web version of the Windows app's PopupMenu). */
export type MenuItem =
  | { header: string }
  | { sep: true }
  | { label: string; checked?: boolean; disabled?: boolean; hint?: string; action: () => void };

interface Open {
  items: MenuItem[];
  x: number;
  y: number;
  /** Bottom of the anchor: the menu opens below it, or above when there is no room. */
  below: number;
  /** The anchor's document: the main window, or the pop-out MIXER window. */
  doc: Document;
}

let show: ((o: Open | null) => void) | null = null;

/** Opens a menu under an element (a button, an LCD). Big rows for fingers; Esc or a tap outside closes it. */
export function openMenu(anchor: Element | { x: number; y: number }, items: MenuItem[]) {
  const el = typeof (anchor as Element).getBoundingClientRect === 'function' ? (anchor as Element) : null; // works across windows
  const r = el
    ? el.getBoundingClientRect()
    : {
        left: (anchor as { x: number }).x,
        top: (anchor as { y: number }).y,
        bottom: (anchor as { y: number }).y,
      };
  show?.({ items, x: r.left, y: r.top, below: r.bottom, doc: el?.ownerDocument ?? document });
}

/** Mount once (App): draws the open menu. */
export function MenuHost() {
  const [open, setOpen] = useState<Open | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; maxH: number } | null>(null);
  useEffect(() => {
    show = setOpen;
    return () => {
      show = null;
    };
  }, []);
  useLayoutEffect(() => {
    if (!open || !box.current) return setPos(null);
    const win = open.doc.defaultView ?? window;
    const zoom = Number(open.doc.body.style.zoom || 1);
    const h = box.current.offsetHeight * zoom,
      w = box.current.offsetWidth * zoom;
    const vh = win.innerHeight,
      vw = win.innerWidth;
    const roomBelow = vh - open.below - 8,
      roomAbove = open.y - 8;
    const top =
      h <= roomBelow || roomBelow >= roomAbove
        ? open.below + 2
        : Math.max(8, open.y - 2 - Math.min(h, roomAbove));
    const maxH = (top >= open.below ? roomBelow : roomAbove) / zoom;
    setPos({ left: Math.max(8, Math.min(open.x, vw - w - 8)) / zoom, top: top / zoom, maxH });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(null);
      }
    };
    const down = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(null);
    };
    const win = open.doc.defaultView ?? window;
    win.addEventListener('keydown', key, true);
    win.addEventListener('pointerdown', down, true);
    return () => {
      win.removeEventListener('keydown', key, true);
      win.removeEventListener('pointerdown', down, true);
    };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div
      ref={box}
      className="pl-menu"
      role="menu"
      style={{
        left: pos?.left ?? 0,
        top: pos?.top ?? 0,
        maxHeight: pos?.maxH,
        visibility: pos ? 'visible' : 'hidden',
      }}
    >
      {open.items.map((it, i): ReactNode => {
        if ('header' in it)
          return (
            <div key={i} className="pl-menu-h">
              {it.header}
            </div>
          );
        if ('sep' in it) return <hr key={i} />;
        return (
          <button
            key={i}
            role="menuitemcheckbox"
            aria-checked={!!it.checked}
            className={`pl-menu-i${it.checked ? ' on' : ''}`}
            disabled={it.disabled}
            data-hint={it.hint}
            onClick={() => {
              setOpen(null);
              it.action();
            }}
          >
            <span className="mtick">{it.checked ? '✓' : ''}</span>
            {it.label}
          </button>
        );
      })}
    </div>,
    open.doc.body,
  );
}
