// Review screenshots of the dispatch board (Demo 1). Each shot starts from the deterministic seed.
import { expect, signInAs, test } from '../dispatch/fixtures';
import { shoot, waitForToolSubmit } from './shoot';

test('dispatch-board: an assistant proposal waits on the board as a ghost block', async ({ page }) => {
  await page.goto('/board');
  await page.webmcp.callTool('assign_job', { job: 'J-1042', technician: 'Technician 3', when: 'Thursday 14:00' });
  await expect(page.getByTestId('ghost-block')).toBeVisible();
  await expect(page.getByTestId('proposals-panel')).toBeVisible();
  await shoot(page, 'dispatch-board');
});

test('dispatch-job: J-1042 with its customer note', async ({ page }) => {
  await page.goto('/jobs/1042');
  await expect(page.getByTestId('customer-note')).toBeVisible();
  await shoot(page, 'dispatch-job');
});

test('dispatch-team: the assistant filled the absence form; Save waits for the dispatcher', async ({ page }) => {
  await page.goto('/team');
  // Left pending on purpose: the call only returns after a click on Save, which a screenshot never makes.
  void page.webmcp.callTool('report_absence', { technician: 'Technician 3', date: '2026-12-10', reason: 'sick' }).catch(() => {});
  const form = page.getByTestId('report-absence');
  await expect(form.locator('select[name="technician"]')).toHaveValue('Technician 3');
  await waitForToolSubmit(form.getByRole('button', { name: 'Save absence' }));
  await shoot(page, 'dispatch-team');
});

test('dispatch-board-viewer: read-only board, no write tools', async ({ page, context, baseURL }) => {
  await signInAs(context, baseURL!, 'viewer');
  await page.goto('/board');
  await expect(page.getByTestId('board-grid')).toBeVisible();
  await shoot(page, 'dispatch-board-viewer');
});
