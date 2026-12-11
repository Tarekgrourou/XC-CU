import { STRINGS } from '../shared/brand';
import { cx } from '../ui/primitives';
import type { PanelView } from './panelView';

export function CornerPill({ view, onOpen }: { view: Pick<PanelView, 'head' | 'glance'>; onOpen: () => void }) {
  const warning = view.head.tone === 'warn';
  const critical = view.head.tone === 'crit';
  return (
    <button type="button" onClick={onOpen} aria-label={STRINGS.pillLabel(view.glance)}
      title={view.head.text} className={cx('xc-pill cu-pill', warning && 'is-warn', critical && 'is-crit')}>
      {(warning || critical) && <span className="xc-dot" aria-hidden="true" />}
      <span className="cu-num">{view.glance}</span>
    </button>
  );
}
