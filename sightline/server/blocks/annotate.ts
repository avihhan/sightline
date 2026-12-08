import type { Page } from '@playwright/test';
import type { ElementTarget } from '../../shared/types.ts';
import { visibleLocate } from './locator.ts';

export type Outline = { x: number; y: number; width: number; height: number; caption: string };

/** The control's box on the current viewport, after it has been scrolled into view. */
export async function outlineOf(page: Page, target: ElementTarget, caption: string): Promise<Outline | undefined> {
  const locator = visibleLocate(page, target);
  if (!(await locator.isVisible().catch(() => false))) return;
  await locator.scrollIntoViewIfNeeded({ timeout: 1_000 }).catch(() => undefined);
  const box = await locator.boundingBox().catch(() => null);
  if (!box || box.width < 2 || box.height < 2) return;
  return {
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    caption: caption.trim().slice(0, 80) || 'Region',
  };
}

/** Writes the plain screenshot, then a copy with the control outlined and named. The overlay is removed. */
export async function saveOutlinedScreenshot(page: Page, plainPath: string, markedPath: string, outline: Outline) {
  await page.screenshot({ path: plainPath });
  await page.evaluate((mark) => {
    document.getElementById('sightline-outline')?.remove();
    const frame = document.createElement('div');
    frame.id = 'sightline-outline';
    const labelInside = mark.y < 28;
    frame.style.cssText = [
      'position:fixed',
      `left:${mark.x}px`,
      `top:${mark.y}px`,
      `width:${Math.max(mark.width, 2)}px`,
      `height:${Math.max(mark.height, 2)}px`,
      'border:3px solid #00e783',
      'box-sizing:border-box',
      'z-index:2147483646',
      'pointer-events:none',
    ].join(';');
    const label = document.createElement('div');
    label.textContent = mark.caption;
    label.style.cssText = [
      'position:absolute',
      'left:-3px',
      labelInside ? 'top:-3px' : 'bottom:100%',
      'background:#03110c',
      'color:#00e783',
      'font:600 13px/1.2 Segoe UI,sans-serif',
      'padding:3px 6px',
      'white-space:nowrap',
      'max-width:240px',
      'overflow:hidden',
    ].join(';');
    frame.appendChild(label);
    document.documentElement.appendChild(frame);
  }, outline);
  try {
    await page.screenshot({ path: markedPath });
  } finally {
    await page.evaluate(() => document.getElementById('sightline-outline')?.remove()).catch(() => undefined);
  }
}
