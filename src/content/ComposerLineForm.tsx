import { composerLineCopy, type LineForm } from '../shared/surfaces';
import { cx } from '../ui/primitives';
import type { LineView } from './panelView';

interface Props {
  line: LineView;
  form: LineForm;
  tone: string;
  label: string;
  onOpen?: () => void;
  onContinue?: () => void;
}

/** The measuring copies and the visible line have identical typography and button boxes. */
export function ComposerLineForm({ line, form, tone, label, onOpen, onContinue }: Props) {
  const copy = composerLineCopy(line, form);
  return (
    <div className="cu-line" data-form={form}>
      <button type="button" className="cu-line-open" onClick={onOpen} aria-label={label} title={label}>
        <span className={cx('xc-chip is-line cu-num', !tone && 'is-quiet', tone)}>
           {line.pct != null && form === 'full' ? (
            <span className="xc-glance-meter" aria-hidden="true"><span style={{ width: `${line.pct}%` }} /></span>
          ) : tone && <span className="xc-dot" aria-hidden="true" />}
          {copy.chip}
        </span>
      </button>
      {copy.link && (
        <span className="cu-line-chat">
          {copy.chat && `${copy.chat} · `}
          <button type="button" className="cu-line-link" aria-label="Continue in new chat" onClick={onContinue}>
            {copy.link}
          </button>
        </span>
      )}
    </div>
  );
}
