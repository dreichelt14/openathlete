import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

import { importRecentRun } from '../../support/activities';
import {
  apiHeaders,
  createAthlete,
  createCoachWithAthlete,
  linkCoach,
} from '../../support/api';
import { pageAs, signIn } from '../../support/browser';
import { API_URL } from '../../support/env';

test.use({ storageState: { cookies: [], origins: [] } });

test('plans a run on the route of an earlier one', async ({
  page,
  request,
}) => {
  const athlete = await createAthlete(request);
  await importRecentRun(request, athlete, 'RUNNING', 9, 30, 'River loop');
  await importRecentRun(request, athlete, 'RUNNING', 8, 60, 'Long way');
  await importRecentRun(request, athlete, 'CYCLING', 7, 60, 'Ride');

  const start = new Date();
  start.setUTCHours(17, 0, 0, 0);
  const created = await request.post(`${API_URL}/event`, {
    headers: apiHeaders(undefined, athlete.accessToken),
    data: {
      type: 'TRAINING',
      name: 'Easy run',
      description: '',
      sport: 'RUNNING',
      startDate: start.toISOString(),
      endDate: new Date(start.getTime() + 3600_000).toISOString(),
    },
  });
  expect(created.status(), await created.text()).toBe(201);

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

test('a coach plans a run on the route of another athlete', async ({
  page,
  browser,
  request,
}) => {
  const { coach, athlete, athleteId } = await createCoachWithAthlete(request);
  const teammate = await createAthlete(request, { firstName: 'Nora' });
  await linkCoach(request, coach, teammate);
  await importRecentRun(request, athlete, 'RUNNING', 9, 30, 'River loop');
  await importRecentRun(request, teammate, 'RUNNING', 8, 60, 'From my door');

  const start = new Date();
  start.setUTCHours(17, 0, 0, 0);
  const created = await request.post(`${API_URL}/event`, {
    headers: apiHeaders(undefined, coach.accessToken),
    data: {
      type: 'TRAINING',
      name: 'Easy run',
      description: '',
      sport: 'RUNNING',
      startDate: start.toISOString(),
      endDate: new Date(start.getTime() + 3600_000).toISOString(),
      athleteId,
    },
  });
  expect(created.status(), await created.text()).toBe(201);

  await signIn(page, coach);
  await page.goto(`/dashboard/calendar/${athleteId}?view=week`);
  await page.getByText('Easy run').first().click();
  const card = page.locator('[data-training-route]');
  await card.getByRole('button', { name: 'Choose from earlier runs' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose from earlier runs' });
  const runs = picker.locator('[data-route-candidate]');
  await expect(runs).toHaveText([/River loop/]);
  await picker.getByRole('combobox', { name: 'Whose runs' }).click();
  await page.getByRole('option', { name: 'All athletes and me' }).click();
  await expect(runs).toHaveText([/From my door.*Nora/, /River loop/]);
  await runs.first().click();
  await expect(page.locator('[data-route-shared]')).toBeVisible();
  await page.getByRole('button', { name: 'Use this route' }).click();
  await expect(card).toContainText('Chosen by the coach');

  // The athlete gets the way, not whose run it was, and only has their own
  const theirs = await pageAs(browser, athlete);
  await theirs.goto('/dashboard/calendar?view=week');
  await theirs.getByText('Easy run').first().click();
  const theirCard = theirs.locator('[data-training-route]');
  await expect(theirCard).toContainText('Chosen by the coach');
  await expect(theirCard).not.toContainText('From my door');
  await theirCard.getByRole('button', { name: 'Change' }).click();
  await expect(theirs.locator('[data-route-candidate]')).toHaveText([
    /River loop/,
  ]);
  await expect(theirs.locator('[data-route-runner]')).toHaveCount(0);
  await theirs.close();
});
