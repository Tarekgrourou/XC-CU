/* The six v2 icons (HANDOFF §0: design/icons, 24 px grid, 1.75 stroke, currentColor), used as-is.
 * The SVG files are bundled as text; only their inner shapes are rendered, inside our own <svg>
 * so size and colour come from the surface. */

import chevronLeft from './icons/chevron-left.svg?raw';
import chevronUp from './icons/chevron-up.svg?raw';
import clock from './icons/clock.svg?raw';
import close from './icons/close.svg?raw';
import pulse from './icons/pulse.svg?raw';
import settings from './icons/settings.svg?raw';

const inner = (svg: string) => svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

const ICONS = {
  'chevron-left': inner(chevronLeft),
  'chevron-up': inner(chevronUp),
  clock: inner(clock),
  close: inner(close),
  pulse: inner(pulse),
  settings: inner(settings),
} as const;

export type XcIconName = keyof typeof ICONS;

export function XcIcon({ name, size = 16, className }: { name: XcIconName; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      // Bundled files from the design folder, not user or page content.
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  );
}
