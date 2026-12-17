import { BRAND } from '../shared/brand';
import { BADGE_COLORS } from '../shared/constants';
import type { toolbarState } from '../shared/toolbar';

type Toolbar = ReturnType<typeof toolbarState>;
const fill = { neutral: '#71717A', warn: BADGE_COLORS.caution, crit: BADGE_COLORS.danger } as const;
const badgeColor = { neutral: '#71717A', warn: '#B45309', crit: '#B91C1C' } as const;

/** R3Glance's 32-unit drawing, rasterized at both native toolbar densities. */
export function drawRing(ring: Toolbar['ring'], size: 16 | 32): ImageData {
  const ctx = new OffscreenCanvas(size, size).getContext('2d');
  if (!ctx) throw new Error('Toolbar canvas unavailable');
  ctx.scale(size / 32, size / 32);
  const start = -Math.PI / 2;
  function arc(color: string, fraction: number) {
    ctx!.beginPath();
    ctx!.strokeStyle = color;
    ctx!.arc(16, 16, 12, start, start + 2 * Math.PI * fraction);
    ctx!.stroke();
  }
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  arc('#E4E4E7', 1);
  if (ring.dashed) ctx.setLineDash([4, 8.566]);
  if (ring.fill) arc(fill[ring.tone], ring.fill / 100);
  return ctx.getImageData(0, 0, size, size);
}

export async function setToolbar(view: Toolbar | null) {
  const action = chrome.action;
  if (view) {
    const { ring } = view;
    await action.setIcon({ imageData: { 16: drawRing(ring, 16), 32: drawRing(ring, 32) } });
    if (ring.badge) {
      await action.setBadgeBackgroundColor({ color: badgeColor[ring.tone] });
      await action.setBadgeTextColor?.({ color: '#FFFFFF' });
    }
  } else {
    await action.setIcon({ path: { 16: 'icons/icon16.png', 32: 'icons/icon32.png' } });
  }
  await action.setBadgeText({ text: view?.ring.badge ?? '' });
  await action.setTitle({ title: view?.title ?? BRAND.name });
}
