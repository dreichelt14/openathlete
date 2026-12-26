import { type APIRequestContext, expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

import { importRecentRun } from '../../support/activities';
import {
  type TestAthlete,
  apiHeaders,
  createAthlete,
  createCoachWithAthlete,
} from '../../support/api';
import { pageAs, signIn } from '../../support/browser';
import { API_URL } from '../../support/env';

test.use({ storageState: { cookies: [], origins: [] } });

async function planRun(
  request: APIRequestContext,
  user: TestAthlete,
  athleteId?: number,
) {
  const start = new Date();
  start.setUTCHours(17, 0, 0, 0);
  const created = await request.post(`${API_URL}/event`, {
    headers: apiHeaders(undefined, user.accessToken),
    data: {
      type: 'TRAINING',
      athleteId,
      name: 'Easy run',
      description: '',
      sport: 'RUNNING',
      startDate: start.toISOString(),
      endDate: new Date(start.getTime() + 3600_000).toISOString(),
    },
  });
  expect(created.status(), await created.text()).toBe(201);
}

test('plans a run on the route of an earlier one', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await importRecentRun(request, athlete, 'RUNNING', 9, 30, 'River loop');
  await importRecentRun(request, athlete, 'RUNNING', 8, 60, 'Long way');
  await importRecentRun(request, athlete, 'CYCLING', 7, 60, 'Ride');

  await planRun(request, athlete);

  await signIn(page, athlete);
  await page.goto('/dashboard/calendar?view=week');
  await page.getByText('Easy run').first().click();
  const card = page.locator('[data-training-route]');
  await card.getByRole('button', { name: 'Choose from earlier runs' }).click();

  const picker = page.getByRole('dialog', { name: 'Choose from earlier runs' });
  const runs = picker.locator('[data-route-candidate]');
  await expect(runs).toHaveText([/Long way/, /River loop/]);
  // 30 minutes at 3 m/s: 5.4 km
  await picker.getByLabel(/^Distance.*Max$/).fill('6');
  await expect(runs).toHaveText([/River loop/]);
  await runs.first().click();
  await page.getByRole('button', { name: 'Use this route' }).click();

  await expect(card).toContainText('From “River loop”');
  await expect(card.locator('.leaflet-container')).toBeVisible();

  const download = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Download GPX track' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/River-loop\.gpx$/);
  expect(await readFile(await file.path(), 'utf8')).toContain('<trkpt ');

  // Kept on the server, and gone once removed
  await page.goto('/dashboard/calendar?view=week');
  await page.getByText('Easy run').first().click();
  await expect(card).toContainText('River loop');
  await card.getByRole('button', { name: 'Remove' }).click();
  await expect(
    card.getByRole('button', { name: 'Choose from earlier runs' }),
  ).toBeVisible();
});

test('a coach plans a run on a route of their own', async ({
  browser,
  page,
  request,
}) => {
  const { coach, athlete, athleteId } = await createCoachWithAthlete(request);
  await importRecentRun(request, athlete, 'RUNNING', 9, 30, 'River loop');
  await planRun(request, coach, athleteId);

  await signIn(page, coach);
  await page.goto('/dashboard/routes');
  await expect(page.getByText('No routes yet.')).toBeVisible();
  const file = (name: string, body: string) => ({
    name,
    mimeType: 'application/gpx+xml',
    buffer: Buffer.from(
      `<gpx version="1.1" creator="e2e" xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`,
    ),
  });
  // A drawn route has neither times nor altitude
  await page
    .locator('input[type="file"]')
    .setInputFiles([
      file(
        'Höhenweg.gpx',
        '<rte><rtept lat="51.10" lon="13.70"/><rtept lat="51.12" lon="13.74"/><rtept lat="51.10" lon="13.78"/></rte>',
      ),
      file('empty.gpx', ''),
    ]);
  await expect(page.getByRole('alert')).toHaveText(
    'empty.gpx: There is no track or route in this file.',
  );
  const kept = page.locator('[data-coach-route]');
  await expect(kept).toHaveText([/Höhenweg/]);
  await kept.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Heath loop');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(kept).toHaveText([/Heath loop/]);

  await page.goto(`/dashboard/calendar/${athleteId}?view=week`);
  await page.getByText('Easy run').first().click();
  const card = page.locator('[data-training-route]');
  await card.getByRole('button', { name: 'Choose a route' }).click();
  await expect(page.locator('[data-route-candidate]')).toHaveText([
    /River loop/,
  ]);
  await page.getByRole('tab', { name: 'My routes' }).click();
  await kept.getByRole('button').click();
  await page.getByRole('button', { name: 'Use this route' }).click();
  await expect(card).toContainText('Heath loop');

  // The session keeps its copy
  await page.goto('/dashboard/routes');
  await kept.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(kept).toHaveCount(0);

  const theirs = await pageAs(browser, athlete);
  await theirs.goto('/dashboard/calendar?view=week');
  await theirs.getByText('Easy run').first().click();
  const planned = theirs.locator('[data-training-route]');
  await expect(planned).toContainText('Heath loop');
  await expect(planned.locator('.leaflet-container')).toBeVisible();
});
