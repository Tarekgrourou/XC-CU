/* The panel (HANDOFF §5): "What's happening now and what do I do?" Draws a PanelView
 * (content/panelView.ts) with the design system's xc-* classes; no decisions are made here.
 * Order is fixed: head, hero, action, notice, other limits, this chat, footer. */

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { BRAND, STRINGS } from '../shared/brand';
import type { HealthAction } from '../shared/health';
import { REPLY_COST_TOOLTIP } from '../shared/replyCost';
import { cx } from '../ui/primitives';
import { XcIcon } from '../ui/XcIcon';
import type { ChatView, HeroView, NoticeView, PanelView, RowView, Tone } from './panelView';

const TONE_CLASS: Record<Tone | 'muted' | 'hollow', string> = { calm: '', warn: 'is-warn', crit: 'is-crit', muted: 'is-muted', hollow: 'is-hollow' };
/** Context segments end at 50 / 75 / 90 / 100 % (Fresh, Growing, Heavy, Near limit). */
const SEGMENTS: Array<[number, number]> = [[0, 50], [50, 75], [75, 90], [90, 100]];

export interface PanelProps {
  view: PanelView;
  onCollapse: () => void;
  onSettings: () => void;
  onNoticeAction: (action: HealthAction) => void;
  /** "Switch to {model}" (only when Claude's model menu can be opened) */
  onSwitch?: () => void;
  /** "Continue in new chat"; omitted when no chat is open */
  onContinue?: () => void;
  /** tooltip for the context size: what the estimate covers and which window */
  contextInfo: string;
  /** Settings → Show debug info */
  debug?: ReactNode;
  style?: CSSProperties;
}

export function Panel({ view, onCollapse, onSettings, onNoticeAction, onSwitch, onContinue, contextInfo, debug, style }: PanelProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Esc folds the panel (outside clicks are handled by the Widget, which knows its own hosts).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onCollapse();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCollapse]);

  return (
    <div ref={ref} role="dialog" aria-label={STRINGS.panelTitle} className="xc-panel cu-panel cu-panel-open" style={style}>
      <div className={cx('xc-head', TONE_CLASS[view.head.tone])}>
        <span className="xc-dot" aria-hidden="true" />
        <span className="xc-text" role="status" title={view.head.text}>
          {view.head.text}
        </span>
        <button type="button" className="xc-icon-btn" aria-label="Collapse panel" title="Collapse" onClick={onCollapse}>
          {/* The design set has only chevron-up; turned over it reads "fold down" (HANDOFF §11). */}
          <XcIcon name="chevron-up" className="rotate-180" />
        </button>
        <button type="button" className="xc-icon-btn" aria-label="Settings" title="Settings" onClick={onSettings}>
          <XcIcon name="settings" />
        </button>
      </div>

      <div className="cu-panel-body cu-scroll">
        {view.firstRun ? (
          <FirstRun />
        ) : (
          <>
            {view.hero && <Hero hero={view.hero} />}
            {view.action?.kind === 'button' && (
              <div className="xc-action">
                <button type="button" className="xc-btn is-primary is-wide" onClick={onSwitch}>
                  {view.action.text}
                </button>
                <small>{view.action.note}</small>
              </div>
            )}
            {view.action?.kind === 'instruction' && (
              <div className="xc-action">
                <p className="cu-instruction">{view.action.text}</p>
                <small>{view.action.note}</small>
              </div>
            )}
            {view.action?.kind === 'wait' && (
              <div className="xc-wait cu-wait">
                <XcIcon name="clock" size={14} />
                {view.action.text}
              </div>
            )}
            {view.notice && <Notice notice={view.notice} onAction={onNoticeAction} />}
            {view.rows.length > 0 && (
              <section className="xc-section" aria-label="Other limits">
                {view.rows.map((r) => (
                  <Row key={r.key} row={r} />
                ))}
              </section>
            )}
            {view.chat && <Chat chat={view.chat} info={contextInfo} onContinue={onContinue} />}
          </>
        )}
        {debug}
      </div>

      {!view.firstRun && (
        <div className="xc-foot">
          {view.foot.cost !== null ? (
            <span className="cu-foot-label cu-num" title={REPLY_COST_TOOLTIP}>
              Reply cost <span>{view.foot.cost}</span>
            </span>
          ) : (
            <span>{view.foot.left}</span>
          )}
          <span className="cu-num">{view.foot.right}</span>
        </div>
      )}
    </div>
  );
}

function Hero({ hero }: { hero: HeroView }) {
  const barTone = hero.tone === 'warn' || hero.tone === 'crit' ? TONE_CLASS[hero.tone] : '';
  return (
    <section className="xc-hero" aria-label={hero.label}>
      <div className="xc-hero-top">
        <span className={cx('xc-num cu-num', TONE_CLASS[hero.tone], hero.dash && 'cu-dash')}>{hero.value}</span>
        <div className="xc-hero-label">
          <b>{hero.label}</b>
          {hero.reset && <span className="cu-num">{hero.reset}</span>}
        </div>
      </div>
      <div className="xc-meter" aria-hidden="true">
        <div className={cx('xc-bar', barTone, hero.stale && 'is-stale')}>
          <i style={{ width: `${hero.used}%` }} />
        </div>
        {hero.time !== null && (
          <div className="xc-time" title="How much of the window has passed">
            <i style={{ width: `${hero.time}%` }} />
          </div>
        )}
      </div>
      {(hero.left || hero.right) && (
        <div className="xc-pace cu-num">
          <span>{hero.left}</span>
          {hero.right && <b className={TONE_CLASS[hero.rightTone]}>{hero.right}</b>}
        </div>
      )}
    </section>
  );
}

function Notice({ notice, onAction }: { notice: NoticeView; onAction: (a: HealthAction) => void }) {
  return (
    <section className={cx('xc-section cu-notice', notice.dashed && 'is-dashed')} aria-label={notice.title}>
      <b>{notice.title}</b>
      {notice.body && <p>{notice.body}</p>}
      {notice.button && (
        <button
          type="button"
          className={cx('xc-btn is-wide cu-btn-38', notice.button.primary && 'is-primary')}
          onClick={() => onAction(notice.button!.action)}
        >
          {notice.button.label}
        </button>
      )}
    </section>
  );
}

function Row({ row }: { row: RowView }) {
  return (
    <div className="xc-row">
      <div className="xc-row-top">
        <span>{row.name}</span>
        <b className="cu-num">{row.value}</b>
      </div>
      <div className="xc-bar is-row" aria-hidden="true">
        <i style={{ width: `${row.fill}%` }} />
      </div>
      <span className={cx('xc-row-meta cu-num', row.metaWarn && 'is-warn')}>{row.meta}</span>
    </div>
  );
}

function Chat({ chat, info, onContinue }: { chat: ChatView; info: string; onContinue?: () => void }) {
  const tone = TONE_CLASS[chat.tone];
  return (
    <section className="xc-section cu-chat" aria-label="This chat">
      {chat.status && (
        <div className="xc-ctx-top">
          <span>This chat</span>
          <b className={tone}>{chat.status}</b>
        </div>
      )}
      {chat.tokens && (
        <>
          <span className="cu-ctx-size cu-num" title={info}>
            {chat.tokens} <span>tokens</span>
          </span>
          <div className={cx('xc-segs', tone)} aria-hidden="true">
            {SEGMENTS.map(([a, b]) => (
              <span key={a}>
                <i style={{ width: `${Math.max(0, Math.min(100, ((chat.fill - a) / (b - a)) * 100))}%` }} />
              </span>
            ))}
          </div>
        </>
      )}
      {chat.hint && <p className="cu-ctx-hint">{chat.hint}</p>}
      {chat.button && onContinue && (
        <button type="button" className={cx('xc-btn is-wide cu-btn-38', chat.button === 'primary' && 'is-primary')} onClick={onContinue}>
          Continue in new chat
        </button>
      )}
    </section>
  );
}

function FirstRun() {
  return (
    <>
      <section className="xc-hero" aria-label="Welcome">
        <p className="cu-welcome">See your Claude limits, and how heavy each chat is.</p>
        <div className="xc-meter" aria-hidden="true">
          <div className="xc-bar" />
          <div className="xc-time" />
        </div>
      </section>
      <section className="xc-section cu-steps">
        <div>
          <span>1</span>
          <span>Your limits appear within a few seconds of opening claude.ai.</span>
        </div>
        <div>
          <span>2</span>
          <span>Open a chat. Its size shows after your next reply.</span>
        </div>
        <div>
          <span>3</span>
          <span>Everything stays in this browser.</span>
        </div>
      </section>
      <span className="cu-disclaimer">{BRAND.disclaimer}</span>
    </>
  );
}
