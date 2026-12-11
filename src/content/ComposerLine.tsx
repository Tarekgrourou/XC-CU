/* Measure complete line variants inside the extension's shadow root. The mount supplies
 * both the whole row width and the free gap beside the site's existing controls. */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { chatReplyCost } from '../shared/glance';
import { useChatCost, useRoute } from '../features/context-meter/useChatCost';
import { isOn } from '../features/registry';
import { BRAND } from '../shared/brand';
import { fitComposerLine, LINE_FORMS, type LineWidths } from '../shared/surfaces';
import { useLimitsState, useNow, useOnline, useStore } from '../ui/hooks';
import { ComposerLineForm } from './ComposerLineForm';
import { bus } from './bus';
import { debugSessionPct } from './debug';
import { panelView, type PanelView } from './panelView';
import { surfaces } from './surfaceStore';
import { useClaudeDark } from './useClaudeDark';

const TONE: Record<PanelView['head']['tone'], string> = { calm: '', hollow: '', warn: 'is-warn', crit: 'is-crit' };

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
          replyCost: isOn(settings, 'replyCost'),
        },
        trackingEnabled: settings.trackingEnabled,
        chat: { replyCost: chatReplyCost(state.replyCosts, state.events, id), page: route.kind, tokens: cost?.contextTokens ?? null, window: cost?.window.tokens ?? 200_000 },
      })
    : null;
  const line = view?.line ?? null;
  const tone = view ? TONE[view.head.tone] : '';

  const measureRef = useRef<HTMLDivElement>(null);
  const [widths, setWidths] = useState<LineWidths | null>(null);
  useLayoutEffect(() => {
    const container = measureRef.current;
    if (!container) return;
    const forms = Array.from(container.children);
    const measure = () => {
      const next = {} as Record<(typeof LINE_FORMS)[number], number>;
      LINE_FORMS.forEach((form, index) => {
        next[form] = Math.ceil(forms[index].getBoundingClientRect().width);
      });
      setWidths(previous => previous && LINE_FORMS.every(form => previous[form] === next[form]) ? previous : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    forms.forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, [line?.label, line?.time, line?.chat, line?.continueLink, line?.pct, tone]);

  const fit = widths ? fitComposerLine(widths, available, rowWidth, Boolean(line?.chat || line?.continueLink)) : null;
  useEffect(() => {
    if (fit) surfaces.report('composerLine', fit === 'none' ? 'no-room' : 'mounted', fit === 'none' ? `${available}px free` : undefined);
  }, [fit, available]);

  if (!line) return null;
  const openContinue = id ? () => bus.emit('continue') : undefined;
  const label = `${BRAND.name}: ${view!.head.text}. Open the panel`;

  return (
    <div className="cu-root" data-theme={dark ? 'dark' : 'light'} style={{ height: '100%', fontFamily: 'var(--cu-font, inherit)' }}>
      <div ref={measureRef} aria-hidden="true" className="cu-line-measure">
        {LINE_FORMS.map(form => <ComposerLineForm key={form} form={form} line={line} tone={tone} label={label} />)}
      </div>
      {fit && fit !== 'none' && (
        <ComposerLineForm form={fit} line={line} tone={tone} label={label}
          onOpen={() => bus.emit('open-panel')} onContinue={openContinue} />
      )}
    </div>
  );
}
