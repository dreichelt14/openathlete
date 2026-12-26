import { type Page, expect, test } from '@playwright/test';

import { createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';

test.use({ storageState: { cookies: [], origins: [] } });

/** A round of about 10 km around a point in Dresden, half of it a path */
const loop = (scale: number) => {
  const points = Array.from({ length: 61 }, (_, i) => {
    const angle = (i / 60) * 2 * Math.PI;
    return [
      51.05 + 0.0143 * scale * Math.sin(angle),
      13.73 + 0.0227 * scale * (Math.cos(angle) - 1),
      Number((120 + 30 * Math.sin(angle * 2)).toFixed(1)),
    ];
  });
  return {
    points,
    distance: Math.round(10_000 * scale),
    ascent: 60,
    descent: 60,
    grade: 4.2,
    surfaces: [
      { group: 'paved', share: 50 },
      { group: 'nature', share: 50 },
    ],
    segments: [
      [0, 30, 'paved'],
      [30, 60, 'nature'],
    ],
    waypoints: [0, 60],
    preferredShare: null,
    mismatches: [],
  };
};

/** openrouteservice is played: no account, no outside request */
async function playService(page: Page, state = 'connected') {
  await page.route('**/routing-service', (route) =>
    route.fulfill({
      json: { state, keyHint: null, quotas: [], checkedAt: null },
    }),
  );
  await page.route('**/tile.openstreetmap.org/**', (route) => route.abort());
  await page.route('**/route-plan/snap', (route) =>
    route.fulfill({
      json: {
        point: route.request().postDataJSON().point,
        distance: 0,
        radius: 300,
      },
    }),
  );
  await page.route('**/route-plan/places?*', (route) =>
    route.fulfill({
      json: [{ label: 'Altmarkt, Dresden', point: [51.05, 13.73] }],
    }),
  );
  const asked: { points: number[][]; distance?: number }[] = [];
  await page.route('**/route-plan', (route) => {
    const body = route.request().postDataJSON();
    asked.push(body);
    const through = body.points.length > 1;
    return route.fulfill({
      json: {
        routes: through ? [loop(1.05)] : [loop(1), loop(0.95), loop(1.1)],
        compared: through ? 1 : 3,
        nextSeed: 3,
      },
    });
  });
  return asked;
}

test('an athlete plans a loop, changes it on the map and saves it', async ({
  page,
  request,
}) => {
  const asked = await playService(page);
  await signIn(page, await createAthlete(request));
  await page.goto('/dashboard/routes');
  await page.getByRole('link', { name: 'Plan on the map' }).click();

  await page.getByRole('button', { name: 'Suggest loops' }).click();
  await expect(page.getByRole('alert')).toContainText('no place yet');
  await page.getByLabel('Start', { exact: true }).fill('Altmarkt');
  await page.getByLabel('Start', { exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Altmarkt, Dresden' }).click();
  await page.getByRole('button', { name: 'Suggest loops' }).click();

  const result = page.locator('[data-route-plan]');
  await expect(
    result.getByRole('group', { name: 'Suggestions' }).getByRole('button'),
  ).toHaveCount(3);
  expect(asked[0].points).toEqual([[51.05, 13.73]]);

  // The route starts under the start's marker: click the far side of it
  const map = page.locator('.leaflet-container');
  const line = await map.locator('path.stroke-chart-5').boundingBox();
  if (!line) throw new Error('No route on the map');
  await page.mouse.click(line.x + 3, line.y + 6);
  await expect(page.locator('[data-planner-note]')).toContainText(
    'now made of waypoints',
  );
  const save = result.getByRole('button', { name: 'Save route' });
  await expect(save).toBeDisabled();

  await page.getByRole('button', { name: 'Calculate route' }).click();
  await expect(save).toBeEnabled();
  const { points } = asked[1];
  expect(points.length).toBeGreaterThan(3);
  expect(points.at(-1)).toEqual(points[0]);

  await save.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Round the park');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(/\/dashboard\/routes$/);
  await expect(page.getByText('Round the park')).toBeVisible();
});

test('clicks set the start and finish of a way from A to B', async ({
  page,
  request,
}) => {
  const asked = await playService(page);
  await signIn(page, await createAthlete(request));
  await page.goto('/dashboard/routes/plan');
  await page.getByText('From A to B').click();
  const map = page.locator('.leaflet-container');
  await map.click({ position: { x: 200, y: 200 } });
  await expect(map.getByTitle('Start')).toBeVisible();
  await map.click({ position: { x: 350, y: 300 } });
  await expect(map.getByTitle('Finish')).toBeVisible();
  await page.getByRole('button', { name: 'Calculate route' }).click();
  await expect(page.locator('[data-route-plan]')).toBeVisible();
  expect(asked[0].points).toHaveLength(2);
  expect(asked[0].distance).toBeUndefined();
});

test('without a key the planner says where to add one', async ({
  page,
  request,
}) => {
  await playService(page, 'disconnected');
  await signIn(page, await createAthlete(request));
  await page.goto('/dashboard/routes/plan');
  await page.getByRole('link', { name: 'Add a key' }).click();
  await expect(page).toHaveURL(/tab=connectors/);
});

test('on a phone the planner points to a computer', async ({
  page,
  request,
}) => {
  await playService(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, await createAthlete(request));
  for (const path of ['/dashboard/routes', '/dashboard/routes/plan']) {
    await page.goto(path);
    await expect(page.getByText('on a computer or tablet')).toBeVisible();
    await expect(page.locator('.leaflet-container')).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
});
