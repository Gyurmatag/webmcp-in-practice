import path from 'node:path';
import { type Locator, type Page, expect } from '@playwright/test';

export const SCREENS_DIR = path.resolve(import.meta.dirname, '../../../.cowork/screens');

/** Full-viewport PNG once fonts are in and entry animations have settled. */
export async function shoot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SCREENS_DIR, `${name}.png`), animations: 'disabled', caret: 'hide' });
}

/** Waits until the agent has filled a declarative form and its submit button waits for the person. */
export async function waitForToolSubmit(button: Locator) {
  await expect.poll(() => button.evaluate((b) => b.matches(':tool-submit-active'))).toBe(true);
}
