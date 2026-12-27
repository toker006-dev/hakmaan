'use client';

import { useEffect, useRef } from 'react';

/** A modal. `stay` keeps it open while money is on its way: neither Esc nor a click outside closes it. */
export function Dialog({ children, close, wide, stay, label }: { children: React.ReactNode; close: () => void; wide?: boolean; stay?: boolean; label?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? 'w' : undefined}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        if (!stay) close();
      }}
      onKeyDown={(e) => {
        if (stay && e.key === 'Escape') e.preventDefault();
      }}
    >
      {children}
    </dialog>
  );
}
