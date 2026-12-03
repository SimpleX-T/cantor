import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Chevron } from './icons';

export interface MenuItem {
  label: string;
  hint?: string;
  onSelect: () => void;
  divider?: boolean;
}

/**
 * The list renders into <body> through a portal. The top bar scrolls
 * horizontally and uses backdrop-filter, and either one clips (or re-anchors)
 * anything positioned inside it — so the menu must live outside it.
 */
export function Menu({ label, icon, items }: { label: string; icon?: ReactNode; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const place = () => {
      const r = btn.current!.getBoundingClientRect();
      const width = list.current?.offsetWidth ?? 280;
      setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !list.current?.contains(t)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btn.current?.focus();
      }
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key);
    list.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus();
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key);
    };
  }, [open]);

  return (
    <div className="menu">
      <button ref={btn} className="tb-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {icon}
        <span>{label}</span>
        <Chevron width={14} height={14} />
      </button>
      {open &&
        createPortal(
          <div
            ref={list}
            className="menu-list"
            role="menu"
            style={{ top: pos.top, left: pos.left }}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
              e.preventDefault();
              const els = [...(list.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]') ?? [])];
              const i = els.indexOf(document.activeElement as HTMLButtonElement);
              els[(i + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length]?.focus();
            }}
          >
            {items.map((it) => (
              <div key={it.label}>
                {it.divider && <hr />}
                <button
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    it.onSelect();
                  }}
                >
                  <span>{it.label}</span>
                  {it.hint && <kbd>{it.hint}</kbd>}
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
