/* The one toast (panel on claude.ai, popup, options page): a short status line, optionally with
 * one action (Undo, Review) that keeps it up longer. */

import { useCallback, useEffect, useState } from 'react';
import { cx } from './primitives';

export type ToastAction = { label: string; run: () => void };
export type ToastState = { msg: string; action?: ToastAction } | null;

/** How long a toast stays: 10 s with an action, 6 s for long text, else 3.2 s. */
export function toastDuration(msg: string, hasAction: boolean): number {
  if (hasAction) return 10_000;
  return msg.length > 90 ? 6_000 : 3_200;
}

export function useToast(): [ToastState, (msg: string, action?: ToastAction) => void, () => void] {
  const [toast, setToast] = useState<ToastState>(null);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), toastDuration(toast.msg, !!toast.action));
    return () => window.clearTimeout(t);
  }, [toast]);
  const show = useCallback((msg: string, action?: ToastAction) => setToast({ msg, action }), []);
  const hide = useCallback(() => setToast(null), []);
  return [toast, show, hide];
}

/** Where it sits: above claude.ai's message box, above the popup footer, or at the page bottom. */
const PLACEMENT = {
  page: 'bottom-24 z-[2147483003] px-4',
  popup: 'bottom-11',
  options: 'bottom-6',
} as const;

export function Toast({ toast, onHide, placement }: { toast: ToastState; onHide: () => void; placement: keyof typeof PLACEMENT }) {
  if (!toast) return null;
  return (
    <div role="status" className={cx('pointer-events-none fixed inset-x-0 flex justify-center', PLACEMENT[placement])}>
      <div className="pointer-events-auto flex max-w-md animate-cu-in items-center gap-3 rounded-lg bg-ink px-3 py-1.5 text-xs text-surface shadow-pill">
        <span className={toast.action ? 'text-left' : 'text-center'}>{toast.msg}</span>
        {toast.action && (
          <button
            type="button"
            onClick={() => {
              toast.action?.run();
              onHide();
            }}
            className="shrink-0 rounded-md px-2 py-0.5 font-medium text-surface underline underline-offset-2 hover:bg-surface/10"
          >
            {toast.action.label}
          </button>
        )}
      </div>
    </div>
  );
}
