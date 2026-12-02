/* The one modal shell: backdrop, dialog with a title, optional subtitle, a scrolling body and a
 * footer. Escape and the backdrop close it; focus moves in on open and back on close
 * (useModalFocus). Content decides its own actions; the shell never adds a primary button. */

import { useId, useRef, type ReactNode } from 'react';
import { CloseIcon } from './Icons';
import { cx } from './primitives';
import { useModalFocus } from './useModalFocus';

export function Modal({
  title,
  subtitle,
  onClose,
  footer,
  children,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
  /** size of the dialog box, e.g. "w-[620px]" */
  className?: string;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, onClose);
  return (
    <div className="fixed inset-0 z-[2147483002] flex items-center justify-center p-4" role="presentation">
      <div className="absolute inset-0 animate-cu-fade bg-black/25" onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx(
          'relative flex max-h-[min(86vh,760px)] max-w-full animate-cu-in flex-col overflow-hidden rounded-2xl border border-line/10 bg-surface shadow-panel focus:outline-none',
          className,
        )}
      >
        <header className="flex items-start justify-between gap-3 border-b border-line/10 px-5 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-ink">
              {title}
            </h2>
            {subtitle && <p className="cu-num truncate text-2xs text-ink-3">{subtitle}</p>}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-line/5 hover:text-ink"
          >
            <CloseIcon />
          </button>
        </header>
        <div className="cu-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line/10 px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}
