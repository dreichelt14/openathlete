// @vitest-environment jsdom
import { TrainingRouteAPI } from '@/api/training-route';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SPORT_TYPE, type TrainingRouteDto } from '@openathlete/shared';

import { TrainingRouteCard } from './training-route-card';

vi.mock('@/hooks/use-units', async () => {
  const { unitsFor } = await import('@/utils/units');
  return { useUnits: () => unitsFor('METRIC') };
});
vi.mock('@/api/event', () => ({
  useGetEventStreamQuery: () => ({
    data: { latlng: [[51, 13]] },
    isPending: false,
  }),
}));
const people = vi.hoisted(() => ({
  me: { athleteId: 1 },
  coached: [] as { athleteId: number; userId: number; name: string }[],
}));
vi.mock('@/api/athlete', () => ({
  useGetMyAthleteQuery: () => ({ data: people.me }),
}));
vi.mock('../clubs/use-coached-athletes', () => ({
  useCoachedAthletes: () => people.coached,
}));
const downloadFile = vi.hoisted(() => vi.fn());
vi.mock('@/utils/csv', () => ({ downloadFile }));
vi.mock('../map/map', () => ({ Map: () => <div data-map /> }));
// Every message renders as its key.
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_target, key) => () => String(key) }),
}));
vi.mock('@/paraglide/runtime', () => ({ getLocale: () => 'en' }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia ??= (() => ({
  matches: false,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
})) as unknown as typeof window.matchMedia;

const session = {
  eventId: 7,
  name: 'Easy run',
  startDate: new Date('2026-11-05T08:00:00Z'),
};

const route: TrainingRouteDto = {
  name: 'Elbe loop',
  distance: 8200,
  elevationGain: 45,
  points: [
    [51, 13, 110],
    [51.1, 13.1, null],
  ],
  source: 'Garmin fenix 8',
  recordedAt: new Date('2026-10-01T08:00:00Z'),
};

describe('the route of a session', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    downloadFile.mockReset();
    people.me = { athleteId: 1 };
    people.coached = [];
  });

  const settle = (ms = 0) =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms));
    });
  const render = async () => {
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <TrainingRouteCard event={session} athleteId={1} />
        </QueryClientProvider>,
      ),
    );
    await settle(20);
  };
  const click = async (selector: string) => {
    await act(async () =>
      document.querySelector<HTMLButtonElement>(selector)!.click(),
    );
    await settle(20);
  };

  it('takes the route of a filtered earlier run', async () => {
    vi.spyOn(TrainingRouteAPI, 'getRoute').mockResolvedValue(null);
    const candidates = vi
      .spyOn(TrainingRouteAPI, 'getCandidates')
      .mockResolvedValue({
        runs: [
          {
            eventId: 11,
            name: 'Elbe loop',
            startDate: new Date('2026-10-01T08:00:00Z'),
            athleteId: 1,
            sport: SPORT_TYPE.RUNNING,
            distance: 8200,
            elevationGain: 45,
            source: 'Garmin fenix 8',
          },
        ],
        nextCursor: null,
      });
    const set = vi.spyOn(TrainingRouteAPI, 'setRoute').mockResolvedValue(route);

    await render();
    await click('[data-choose-route]');
    const max =
      document.querySelectorAll<HTMLInputElement>('fieldset input')[1];
    await act(async () => {
      // React only hears of a value set through the native setter
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(max, '8,5');
      max.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle(260);
    expect(candidates).toHaveBeenLastCalledWith(
      7,
      expect.objectContaining({ maxDistance: 8500, minDistance: undefined }),
      undefined,
    );

    // An athlete has their own runs only
    expect(document.querySelector('[data-route-runner]')).toBeNull();
    await click('[data-route-candidate="11"]');
    expect(document.querySelector('[data-route-shared]')).toBeNull();
    await click('[data-use-route]');
    expect(set.mock.calls[0][0]).toEqual({ eventId: 7, activityEventId: 11 });
    expect(container.querySelector('[data-map]')).not.toBeNull();
    expect(container.textContent).toContain('8.20 km · 45');
    expect(container.textContent).toContain('Garmin fenix 8');
  });

  it('downloads the route as GPX', async () => {
    vi.spyOn(TrainingRouteAPI, 'getRoute').mockResolvedValue(route);
    const gpx = new Blob(['<gpx/>'], { type: 'application/gpx+xml' });
    const get = vi
      .spyOn(TrainingRouteAPI, 'getRouteGpx')
      .mockResolvedValue(gpx);
    await render();
    await click('[data-route-gpx]');
    expect(get).toHaveBeenCalledWith(7);
    expect(downloadFile).toHaveBeenCalledWith('2026-10-01-Elbe-loop.gpx', gpx);
  });

  it('warns a coach who takes the run of someone else', async () => {
    people.me = { athleteId: 3 };
    people.coached = [
      { athleteId: 1, userId: 1, name: 'Ada' },
      { athleteId: 2, userId: 2, name: 'Ben' },
    ];
    const shared = { ...route, name: null, recordedAt: null };
    vi.spyOn(TrainingRouteAPI, 'getRoute').mockResolvedValue(shared);
    vi.spyOn(TrainingRouteAPI, 'getRouteGpx').mockResolvedValue(new Blob());
    vi.spyOn(TrainingRouteAPI, 'getCandidates').mockResolvedValue({
      runs: [
        {
          eventId: 12,
          athleteId: 2,
          name: 'Ben’s loop',
          startDate: new Date('2026-10-01T08:00:00Z'),
          sport: SPORT_TYPE.RUNNING,
          distance: 8200,
          elevationGain: 45,
          source: null,
        },
      ],
      nextCursor: null,
    });
    await render();
    expect(container.textContent).toContain('training_route_from_coach');
    await click('[data-route-gpx]');
    expect(downloadFile.mock.calls[0][0]).toBe('2026-11-05-Easy-run.gpx');

    const change = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'training_route_change',
    )!;
    await act(async () => change.click());
    await settle(20);
    expect(document.querySelector('[data-route-runner]')).not.toBeNull();
    await click('[data-route-candidate="12"]');
    expect(document.querySelector('[data-route-shared]')).not.toBeNull();
  });

  it('removes the route', async () => {
    vi.spyOn(TrainingRouteAPI, 'getRoute').mockResolvedValue(route);
    vi.spyOn(TrainingRouteAPI, 'removeRoute').mockResolvedValue();
    await render();
    const remove = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'remove',
    )!;
    await act(async () => remove.click());
    await settle(20);
    expect(container.querySelector('[data-choose-route]')).not.toBeNull();
  });

  it('says so when the route cannot be read, rather than offering one', async () => {
    vi.spyOn(TrainingRouteAPI, 'getRoute').mockRejectedValue(new Error());
    act(() =>
      root.render(
        <QueryClientProvider
          client={
            new QueryClient({ defaultOptions: { queries: { retry: false } } })
          }
        >
          <TrainingRouteCard event={session} athleteId={1} />
        </QueryClientProvider>,
      ),
    );
    await settle(20);
    expect(container.textContent).toContain('training_route_load_failed');
    expect(container.querySelector('[data-choose-route]')).toBeNull();
  });
});
