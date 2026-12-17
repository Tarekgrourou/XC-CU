/* The panel (HANDOFF §5): "What's happening now and what do I do?" Draws a PanelView
 * (content/panelView.ts) with the design system's xc-* classes; no decisions are made here.
 * Order is fixed: head, hero, action, notice, other limits, this chat, footer. */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { BRAND, STRINGS } from '../shared/brand';
import { tipForDay, type TipId } from '../shared/panel-tips';
import type { SpendingCredits } from '../shared/usage-extras';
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
  welcome?: boolean;
  tipSettings: { showPanelTips: boolean; hiddenTips: TipId[] };
  onHideTip: (id: TipId) => void;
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

export function Panel({ view, welcome, tipSettings, onHideTip, onCollapse, onSettings, onNoticeAction, onSwitch, onContinue, contextInfo, debug, style }: PanelProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Esc folds the panel (outside clicks are handled by the Widget, which knows its own hosts).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onCollapse();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCollapse]);

  const round3 = view.round3;
  const title = welcome ? `Welcome to ${BRAND.name}` : view.credits?.head ?? round3?.head ?? view.head.text;
  return (
    <div ref={ref} role="dialog" aria-label={STRINGS.panelTitle} className="xc-panel cu-panel cu-panel-open" style={style}>
      <div className={cx('xc-head', !welcome && TONE_CLASS[view.head.tone])}>
        <span className="xc-dot" aria-hidden="true" />
        <span className="xc-text" role="status" title={title}>
          {title}
        </span>
        {!welcome && (
          <>
            {round3?.nextReset && <span className="xc-panel-next cu-num">next reset {round3.nextReset}</span>}
            <button type="button" className="xc-icon-btn" aria-label="Collapse panel" title="Collapse" onClick={onCollapse}>
              <XcIcon name="chevron-up" className="rotate-180" />
            </button>
            <button type="button" className="xc-icon-btn" aria-label="Settings" title="Settings" onClick={onSettings}>
              <XcIcon name="settings" />
            </button>
          </>
        )}
      </div>

      <div className="cu-panel-body cu-scroll">
        {welcome ? <Welcome onClose={onCollapse} /> : view.firstRun ? (
          <FirstRun />
        ) : view.credits ? (
          <CreditsBody credits={view.credits} chat={view.chat} onContinue={onContinue} />
        ) : round3 ? (
          <Round3Body view={round3} chat={view.chat} info={contextInfo} onContinue={onContinue}
            tipSettings={tipSettings} onHideTip={onHideTip}
            onUsage={() => onNoticeAction('usage-page')} />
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
        {!welcome && round3 && view.notice && view.notice.title !== 'Nothing to do but wait' && (
          <Notice notice={{ ...view.notice, button: view.notice.button && { ...view.notice.button, primary: false } }} onAction={onNoticeAction} />
        )}
        {!welcome && debug}
      </div>

      {!welcome && (view.credits ? (
        <div className="xc-foot xc-credits-foot">
          <button type="button" className="cu-line-link" onClick={() => onNoticeAction('usage-page')}>Figures from Settings → Usage.</button>
          <span>Turning credits off is there too.</span>
        </div>
      ) : round3 ? (
        <div className="xc-foot xc-panel-updated cu-num">{round3.footer}</div>
      ) : !view.firstRun && (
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
      ))}
    </div>
  );
}

function Hero({ hero }: { hero: HeroView }) {
  const barTone = hero.tone === 'warn' || hero.tone === 'crit' ? TONE_CLASS[hero.tone] : '';
  return (
    <section className="xc-hero" aria-label={hero.label}>
      <div className="xc-hero-top">
        <span className={cx('xc-num cu-num', TONE_CLASS[hero.tone])}>{hero.value}</span>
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
          className={cx('xc-btn is-wide', notice.button.primary && 'is-primary')}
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
        <button type="button" className={cx('xc-btn is-wide', chat.button === 'primary' && 'is-primary')} onClick={onContinue}>
          Continue in new chat
        </button>
      )}
    </section>
  );
}

const TOUR = [
  ['Under the message box', 'Your most urgent limit in one line. Grey means fine, amber or red means look.'],
  ['Usage in the sidebar', "Opens this panel: your limits, ways back when you run low, and this chat’s cost."],
  ['The toolbar icon', 'Today and History from any tab.'],
] as const;

function Welcome({ onClose }: { onClose: () => void }) {
  return (
    <>
      <p className="xc-tour-lead">See how much of Claude you’ve used, and when it comes back.</p>
      <ol className="xc-section xc-tour">
        {TOUR.map(([title, hint], index) => (
          <li key={title}><span className="xc-panel-step" aria-hidden="true">{index + 1}</span>
            <div><b>{title}</b><p>{hint}</p></div>
          </li>
        ))}
      </ol>
      <div className="xc-action"><button type="button" className="xc-btn is-primary" onClick={onClose}>Got it</button></div>
      <p className="xc-tour-note">Everything stays in this browser. {BRAND.disclaimer}.</p>
    </>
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

type Round3 = NonNullable<PanelView['round3']>;

function Meter({ fill, tick = null, slim = false }: { fill: number; tick?: number | null; slim?: boolean }) {
  return (
    <div className={cx('xc-bar xc-panel-meter', slim && 'is-row')} aria-hidden="true">
      <i style={{ width: `${fill}%` }} />
      {tick !== null && <span className="xc-panel-tick" style={{ left: `${tick}%` }} />}
    </div>
  );
}

function Round3Body({ view, chat, info, onContinue, onUsage, tipSettings, onHideTip }: {
  view: Round3;
  chat: ChatView | null;
  info: string;
  onContinue?: () => void;
  onUsage: () => void;
  tipSettings: PanelProps['tipSettings'];
  onHideTip: PanelProps['onHideTip'];
}) {
  const { mode, rows, allowance } = view;
  const out = mode === 'reached';
  const calm = mode === 'calm';
  const primary = mode === 'crit' || (mode === 'warn' && (chat?.tone === 'warn' || chat?.tone === 'crit'));
  return (
    <>
      <section className="xc-panel-limits" aria-label="Limits">
        {!calm && (
          <>
            <b className="xc-panel-limit-label">{view.label}</b>
            <div className={cx('xc-panel-figure cu-num', mode === 'warn' ? 'is-warn' : 'is-crit')}>
              <span className={cx('xc-num', mode === 'warn' ? 'is-warn' : 'is-crit')}>{view.figure}</span>
              {!out && <span>used</span>}
            </div>
            {!out && view.fill !== null && <Meter fill={view.fill} tick={view.tick} />}
            {view.tick !== null && <span className="xc-panel-pace">even pace</span>}
            {view.detail && <p>{view.detail}</p>}
            {view.runOut && <b className="xc-panel-runout">{view.runOut}</b>}
            {view.replies && <b className="xc-panel-replies">{view.replies}</b>}
          </>
        )}
        {(calm || mode === 'warn') && rows.length > 0 && (
          <div className={cx('xc-panel-limit-rows', !calm && 'is-compact')}>
            {rows.map(row => (
              <div key={row.key} className="xc-panel-limit-row">
                <div><span>{row.name}</span><span className="cu-num"><b>{row.value}</b>
                  {calm ? row.fill !== null && ' used' : row.reset && ` · resets ${row.reset}`}
                </span></div>
                {calm && row.fill !== null && <Meter fill={row.fill} tick={row.tick} slim />}
                {calm && row.detail && <span className="xc-panel-meta">{row.detail}</span>}
              </div>
            ))}
          </div>
        )}
      </section>
      {allowance && (
        <section className="xc-panel-allowance" aria-label="Today's allowance">
          <div><b>Today's allowance</b><b className="cu-num">{allowance.value}</b></div>
          {allowance.fill !== null && <Meter fill={allowance.fill} slim />}
          <p className="xc-panel-meta">{allowance.detail}</p>
        </section>
      )}
      {chat && <Round3Chat chat={chat} mode={mode} primary={primary} cost={view.chatCost} info={info} onContinue={onContinue} />}
      {(calm || mode === 'warn') && tipSettings.showPanelTips && <PanelTip hidden={tipSettings.hiddenTips} onHide={onHideTip} />}
      {mode === 'crit' && view.waitPreview && (
        <section className="xc-panel-wait-preview" aria-label="If you run out">
          <span className="xc-cap">If you run out</span>
          <div><span>Wait</span><b className="cu-num">{view.waitPreview}</b></div>
        </section>
      )}
      {out && (
        <>
          <section className="xc-section xc-panel-ways" aria-label="Ways back">
            <span className="xc-cap">Ways back, cheapest first</span>
            <ol>
              {view.ways.map((way, i) => (
                <li key={way}>
                  <span className="xc-panel-step" aria-hidden="true">{i + 1}</span>
                  <div><div><b>Wait</b><span>free</span></div><p className="xc-panel-meta">{way}</p></div>
                </li>
              ))}
              {view.extraWays?.rows.map((way, i) => (
                <li key={way.title}>
                  <span className="xc-panel-step" aria-hidden="true">{view.ways.length + i + 1}</span>
                  <div><div><b>{way.title}</b><span>{way.meta}</span></div>
                    {way.detail && <p className="xc-panel-meta">{way.detail}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
          <button type="button" className={cx('xc-btn is-wide', view.extraWays?.primary && 'is-primary')} onClick={onUsage}>Open Settings → Usage</button>
        </>
      )}
    </>
  );
}

function Round3Chat({ chat, mode, primary, cost, info, onContinue }: {
  chat: ChatView;
  mode: Round3['mode'];
  primary: boolean;
  cost: string;
  info: string;
  onContinue?: () => void;
}) {
  const out = mode === 'reached';
  const tokens = chat.tokens?.replace(' / ', ' of ');
  const showSegments = mode === 'calm' || mode === 'warn';
  return (
    <section className={cx('xc-section xc-panel-chat', out && 'is-compact')} aria-label="This chat">
      <div className="xc-panel-chat-head">
        {out ? (
          <>
            <span title={info}>This chat{chat.status && <> · <b>{chat.status}</b></>}{chat.tokens && ` · ${chat.tokens.split(' / ')[0]} tokens`}</span>
            {onContinue && <button type="button" className="cu-line-link" onClick={onContinue}>Continue</button>}
          </>
        ) : <><b>This chat</b><b className="xc-panel-meta">{chat.status}</b></>}
      </div>
      {showSegments && tokens && (
        <div className="xc-segs" aria-hidden="true">
          {SEGMENTS.map(([start]) => <span key={start}>{chat.fill >= start && <i />}</span>)}
        </div>
      )}
      {!out && (tokens || cost || chat.hint) && (
        <p>{tokens && <span title={info}>{tokens} tokens. </span>}{cost || chat.hint}</p>
      )}
      {onContinue && primary && <button type="button" className="xc-btn is-primary is-wide" onClick={onContinue}>Continue in new chat</button>}
    </section>
  );
}

function PanelTip({ hidden, onHide }: { hidden: readonly TipId[]; onHide: (id: TipId) => void }) {
  const [offset, setOffset] = useState(0);
  const tip = tipForDay(new Date(), hidden, offset);
  if (!tip) return null;
  return (
    <aside className="xc-panel-tip">
      <p>{tip.text}</p>
      <button type="button" className="xc-icon-btn" title="Another tip" aria-label="Another tip" onClick={() => setOffset(value => value + 1)}>↻</button>
      <button type="button" className="xc-icon-btn" title="Hide this tip" aria-label="Hide this tip" onClick={() => onHide(tip.id)}><XcIcon name="close" /></button>
    </aside>
  );
}

function CreditsBody({ credits, chat, onContinue }: { credits: SpendingCredits; chat: ChatView | null; onContinue?: () => void }) {
  return (
    <>
      <section className="xc-panel-limits" aria-label="Spending since lockout">
        <b>Spent since {credits.since}</b>
        <span className="xc-num is-warn cu-num">{credits.spent}</span>
        {credits.planBack && <p>Your plan takes over again at <b>{credits.planBack}</b>.</p>}
      </section>
      {(credits.monthSpent || credits.balance || credits.gift) && (
        <section className="xc-section xc-credits-detail" aria-label="Usage credits">
          {credits.monthSpent && <div><b>This month</b><span><b>{credits.monthSpent}</b>{credits.cap && ` of ${credits.cap} cap`}</span></div>}
          {credits.monthFill !== null && <Meter fill={credits.monthFill} slim />}
          {credits.balance && <div><span>Balance</span><b>{credits.balance}</b></div>}
          {credits.gift && <div><span>Free credit from Claude</span><span>{credits.gift}</span></div>}
        </section>
      )}
      {chat && (
        <section className="xc-section xc-panel-chat is-compact" aria-label="This chat">
          <div className="xc-panel-chat-head">
            <b>This chat{chat.status && ` · ${chat.status}`}</b>
            {chat.tokens && <span>{chat.tokens.split(' / ')[0]} tokens</span>}
          </div>
        </section>
      )}
      {onContinue && <button type="button" className="xc-btn is-primary is-wide" onClick={onContinue}>Continue in new chat</button>}
    </>
  );
}
