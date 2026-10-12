/* Our rows in Claude's left sidebar: "Usage Monitor" (session %, status dot) and
 * "Chat index". Rendered in their own shadow root; geometry and type come from a
 * real Claude nav row via CSS variables set by claudeDom.setSidebarHost. */

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { isOn } from '../features/registry';
import { DANGER_AT } from '../shared/constants';
import { healthIssue } from '../shared/health';
import { effectiveWindow } from '../shared/limits';
import { useNow, useStore } from '../ui/hooks';
import { IndexIcon, PulseIcon } from '../ui/Icons';
import { cx } from '../ui/primitives';
import { bus } from './bus';
import { useClaudeDark } from './useClaudeDark';

function useCompact(host: HTMLElement): boolean {
  const [compact, setCompact] = useState(() => host.hasAttribute('data-compact'));
  useEffect(() => {
    const mo = new MutationObserver(() => setCompact(host.hasAttribute('data-compact')));
    mo.observe(host, { attributes: true, attributeFilter: ['data-compact'] });
    return () => mo.disconnect();
  }, [host]);
  return compact;
}

function useStreaming(): boolean {
  const [count, setCount] = useState(0);
  useEffect(() => bus.on('stream', ({ state }) => setCount((c) => Math.max(0, c + (state === 'start' ? 1 : -1)))), []);
  return count > 0;
}

const rowStyle: CSSProperties = {
  marginLeft: 'var(--cu-sb-inset, 0px)',
  width: 'var(--cu-sb-width, 100%)',
  maxWidth: 'calc(100% - var(--cu-sb-inset, 0px))',
  height: 'var(--cu-sb-h, 32px)',
  borderRadius: 'var(--cu-sb-radius, 8px)',
  fontSize: 14,
  lineHeight: '20px',
  fontWeight: 400,
  fontFamily: 'var(--cu-font, ui-sans-serif, system-ui, sans-serif)',
};

function Row({
  label,
  title,
  icon,
  tinted,
  compact,
  trailing,
  compactMark,
  onClick,
}: {
  label: string;
  title: string;
  icon: ReactNode;
  tinted?: boolean;
  compact: boolean;
  trailing?: ReactNode;
  compactMark?: ReactNode;
  /** omitted for a static status row */
  onClick?: () => void;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      {...(onClick ? { type: 'button' as const, onClick } : { role: 'status' })}
      title={title}
      aria-label={title}
      className={cx(
        'relative block shrink-0 select-none overflow-hidden text-left',
        tinted ? 'cursor-default bg-accent/10 text-accent' : 'transition-colors duration-150 hover:bg-line/5',
      )}
      style={{ ...rowStyle, ...(tinted ? {} : { color: 'var(--cu-sb-color, rgb(var(--cu-ink-2)))' }) }}
    >
      <span
        className="absolute top-1/2 -translate-y-1/2 [&>svg]:h-full [&>svg]:w-full"
        style={{
          left: 'var(--cu-sb-icon-left, 10px)',
          width: 'var(--cu-sb-icon-size, 16px)',
          height: 'var(--cu-sb-icon-size, 16px)',
        }}
        aria-hidden="true"
      >
        {icon}
        {compact && compactMark}
      </span>
      {!compact && (
        <>
          <span
            className="absolute top-1/2 -translate-y-1/2 truncate leading-5"
            style={{ left: 'var(--cu-sb-text-left, 36px)', right: trailing ? 64 : 8 }}
          >
            {label}
          </span>
          {trailing && <span className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1.5">{trailing}</span>}
        </>
      )}
    </Tag>
  );
}

export function SidebarRows({ host }: { host: HTMLElement }) {
  const state = useStore();
  const now = useNow(15_000);
  const dark = useClaudeDark(state?.settings.theme);
  const compact = useCompact(host);
  const streaming = useStreaming();
  if (!state) return null;

  const showMonitor = state.settings.showSidebarItem;
  const showIndex = isOn(state.settings, 'chatIndex');
  if (!showMonitor && !showIndex) return null;

  const session = effectiveWindow(state.limits?.session ?? null, now);
  const pct = session ? Math.round(session.utilization) : null;
  const issue = healthIssue(state.health);
  const warn = issue?.level === 'warn';
  const dotTone = warn ? 'bg-caution' : pct !== null && pct >= DANGER_AT ? 'bg-danger' : 'bg-accent';
  const status = [
    pct !== null ? `session ${pct}% used` : 'no limits synced yet',
    streaming ? 'Claude is replying' : null,
    warn ? issue!.title : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const dot = (extra?: string) => (
    <span className={cx('block h-1.5 w-1.5 shrink-0 rounded-full', dotTone, streaming && 'animate-cu-pulse', extra)} aria-hidden="true" />
  );

  return (
    <div className={cx('cu-root', dark && 'cu-dark')}>
      <div className="flex flex-col gap-px py-px">
        {showMonitor && (
          <Row
            tinted
            compact={compact}
            label="Usage Monitor"
            title={`Usage Monitor — ${status}`}
            icon={<PulseIcon strokeWidth={1.6} />}
            trailing={
              <>
                {pct !== null && (
                  <span className="cu-num rounded-full bg-accent/15 px-1.5 py-px text-2xs font-medium text-accent">{pct}%</span>
                )}
                {dot()}
              </>
            }
            compactMark={dot('absolute -right-1 -top-1 ring-2 ring-surface')}
          />
        )}
        {showIndex && (
          <Row
            compact={compact}
            label="Chat index"
            title="Chat index — search and browse chats by project"
            icon={<IndexIcon strokeWidth={1.5} />}
            onClick={() => bus.emit('open-index')}
          />
        )}
      </div>
    </div>
  );
}
