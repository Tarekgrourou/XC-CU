/* The composer line (HANDOFF §4; board Light "Composer line"): a quiet line in the free space of
 * the row under Claude's message box. A chip with the hero limit and its time ("Session 22% ·
 * resets in 2h 49m", amber / red with the panel head), then "Heavy chat · Continue in new chat"
 * once the open chat is Heavy or Near limit. Words and tone come from the panel view model.
 * The host is positioned over free space only (mountSurfaces.tsx), so Claude's disclaimer and
 * model selector are never pushed, wrapped or covered. When space runs out it loses the chat
 * link, then the time, then everything; under a message box narrower than ~300 px it hides
 * ('no-room': the corner pill takes over). The chip opens the panel; the link opens "Continue in new chat". */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useChatCost, useRoute } from '../features/context-meter/useChatCost';
import { isOn } from '../features/registry';
import { BRAND } from '../shared/brand';
import { fitComposerLine, type LineWidths } from '../shared/surfaces';
import { useLimitsState, useNow, useOnline, useStore } from '../ui/hooks';
import { cx } from '../ui/primitives';
import { bus } from './bus';
import { debugSessionPct } from './debug';
import { panelView, type LineView, type PanelView } from './panelView';
import { surfaces } from './surfaceStore';
import { useClaudeDark } from './useClaudeDark';

const TONE: Record<PanelView['head']['tone'], string> = { calm: '', hollow: '', warn: 'is-warn', crit: 'is-crit' };
/** the gap between the chip and the chat link (board: 10 px) */
const GAP_PX = 10;

/** A number the mount writes on the host: `data-width` (the free gap), `data-row-width` (the row). */
function useHostNumber(host: HTMLElement, attr: string): number {
  const read = () => Number(host.getAttribute(attr) ?? 0);
  const [w, setW] = useState(read);
  useEffect(() => {
    const mo = new MutationObserver(() => setW(read()));
    mo.observe(host, { attributes: true, attributeFilter: [attr] });
    return () => mo.disconnect();
  }, [host, attr]);
  return w;
}

function Chip({ line, tone, time }: { line: LineView; tone: string; time: boolean }) {
  return (
    <span className={cx('xc-chip is-line cu-num', tone)}>
      <span className="xc-dot" aria-hidden="true" />
      {line.label}
      {time && line.time ? ` · ${line.time}` : ''}
    </span>
  );
}

function ChatLink({ chat, onContinue }: { chat: string; onContinue?: () => void }) {
  return (
    <span className="cu-line-chat">
      {chat} ·{' '}
      {onContinue ? (
        <button type="button" className="cu-line-link" onClick={onContinue}>
          Continue in new chat
        </button>
      ) : (
        <b className="cu-line-link">Continue in new chat</b>
      )}
    </span>
  );
}

export function ComposerLine({ host }: { host: HTMLElement }) {
  const route = useRoute();
  // Keyed on the URL's conversation id: switching chats never shows the previous chat's context.
  const id = route.conversationId;
  const state = useStore({ conversationId: id });
  const now = useNow(15_000);
  const online = useOnline();
  const dark = useClaudeDark(state?.settings.theme);
  const available = useHostNumber(host, 'data-width');
  const rowWidth = useHostNumber(host, 'data-row-width');
  const cost = useChatCost(state, id);
  const limitsState = useLimitsState(state, now, { sessionOverride: debugSessionPct() });

  const settings = state?.settings;
  const view = settings
    ? panelView({
        ls: limitsState,
        limits: state.limits,
        health: state.health,
        failingSurfaces: [],
        online,
        now,
        features: {
          contextMeter: isOn(settings, 'contextMeter'),
          paceIndicator: isOn(settings, 'paceIndicator'),
          replyCost: false,
        },
        trackingEnabled: settings.trackingEnabled,
        chat: { page: route.kind, tokens: cost?.contextTokens ?? null, window: cost?.window.tokens ?? 200_000 },
      })
    : null;
  const line = view?.line ?? null;
  const tone = view ? TONE[view.head.tone] : '';

  // Measure the three forms off-screen, then pick the one that fits.
  const measureRef = useRef<HTMLDivElement>(null);
  const [widths, setWidths] = useState<LineWidths | null>(null);
  const key = line ? `${line.label}|${line.time}|${line.chat}|${tone}` : '';
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const w = (m: string) => Math.ceil(el.querySelector(`[data-m="${m}"]`)?.getBoundingClientRect().width ?? 0);
    const noLink = w('chip');
    setWidths({ full: line?.chat ? noLink + GAP_PX + w('chat') : noLink, noLink, label: w('label') });
  }, [key]);

  const fit = widths ? fitComposerLine(widths, available, rowWidth) : null;
  useEffect(() => {
    if (fit) surfaces.report('composerLine', fit === 'none' ? 'no-room' : 'mounted', fit === 'none' ? `${available}px free` : undefined);
  }, [fit, available]);

  if (!line) return null;
  const openContinue = id ? () => bus.emit('continue') : undefined;
  const label = `${BRAND.name}: ${view!.head.text}. Open the panel`;

  return (
    <div className="cu-root" data-theme={dark ? 'dark' : 'light'} style={{ height: '100%', fontFamily: 'var(--cu-font, inherit)' }}>
      {/* Off-screen measuring: the same chips and link as the line. */}
      <div ref={measureRef} aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 flex whitespace-nowrap">
        <span data-m="chip" className="inline-flex">
          <Chip line={line} tone={tone} time />
        </span>
        <span data-m="label" className="inline-flex">
          <Chip line={line} tone={tone} time={false} />
        </span>
        {line.chat && (
          <span data-m="chat" className="inline-flex">
            <ChatLink chat={line.chat} />
          </span>
        )}
      </div>
      {fit && fit !== 'none' && (
        <div className="cu-line">
          <button type="button" className="cu-line-open" onClick={() => bus.emit('open-panel')} aria-label={label} title={label}>
            <Chip line={line} tone={tone} time={fit !== 'label'} />
          </button>
          {fit === 'full' && line.chat && <ChatLink chat={line.chat} onContinue={openContinue} />}
        </div>
      )}
    </div>
  );
}
