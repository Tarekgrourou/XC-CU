/* The one modal shell (HANDOFF §6.4 board "Continue in new chat"): scrim, a 440 px dialog with a
 * title, an optional subtitle and a round close button, a scrolling body and a footer. No rules
 * between the parts. Escape and the scrim close it; focus moves in on open and back on close
 * (useModalFocus). Content decides its own actions; the shell never adds a primary button. */

import { useId, useRef, type ReactNode } from 'react';
import { cx } from './primitives';
import { useModalFocus } from './useModalFocus';
import { XcIcon } from './XcIcon';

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
  /** extra classes for the dialog box */
  className?: string;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, onClose);
  return (
    <div className="fixed inset-0 z-[2147483002] flex items-center justify-center p-4" role="presentation">
      <div className="xc-scrim animate-cu-fade" onClick={onClose} />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={cx('cu-dialog animate-cu-in', className)}>
        <header className="cu-dialog-head">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="cu-dialog-title">
              {title}
            </h2>
            {subtitle && <p className="cu-dialog-sub cu-num">{subtitle}</p>}
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="cu-dialog-close">
            <XcIcon name="close" size={14} />
          </button>
        </header>
        <div className="cu-dialog-body cu-scroll">{children}</div>
        {footer && <footer className="cu-dialog-foot">{footer}</footer>}
      </div>
    </div>
  );
}
