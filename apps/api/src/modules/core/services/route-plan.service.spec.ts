import { planRouteDtoSchema } from '@openathlete/shared';

import { RoutePlanService } from './route-plan.service';
import { RoutingServiceService } from './routing-service.service';

const answer = {
  features: [
    {
      geometry: {
        coordinates: [
          [13, 51, 100],
          [13, 51.01, 100],
        ],
      },
      properties: { way_points: [0, 1] },
    },
  ],
};

describe('RoutePlanService', () => {
  const ask = jest.fn();
  const service = new RoutePlanService({
    ask,
  } as unknown as RoutingServiceService);
  const plan = (body: object) =>
    service.plan(1, planRouteDtoSchema.parse(body));

  beforeEach(() => ask.mockReset());

  it('compares more loops only when there are wishes to compare by', async () => {
    ask.mockImplementation((_user, _use, requests: unknown[]) =>
      Promise.resolve(requests.map(() => answer)),
    );
    const loop = { points: [[51, 13]], distance: 5000 };

    expect(await plan(loop)).toMatchObject({ compared: 3 });
    expect(await plan({ ...loop, terrain: 'flat' })).toMatchObject({
      compared: 10,
      routes: { length: 3 },
    });
  });

  it('sends longitude first and one request for given points', async () => {
    ask.mockResolvedValue([answer]);

    const { routes } = await plan({
      points: [
        [51, 13],
        [51.01, 13],
      ],
      trail: true,
    });

    expect(routes).toHaveLength(1);
    const [, use, requests] = ask.mock.calls[0];
    expect(use).toBe('directions');
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toContain('foot-hiking');
    expect(requests[0].data.coordinates).toEqual([
      [13, 51],
      [13, 51.01],
    ]);
    expect(requests[0].data.options).not.toHaveProperty('round_trip');
  });

  it('refuses an answer without a way', async () => {
    ask.mockResolvedValue([{ features: [] }]);
    await expect(plan({ points: [[51, 13]], distance: 5000 })).rejects.toThrow(
      'ROUTING_NO_WAY',
    );
  });

  it('snaps a point, or says that no way is near', async () => {
    const point: [number, number] = [51, 13];
    ask.mockResolvedValue([
      { locations: [{ location: [13.1, 51.1], snapped_distance: 12 }] },
    ]);
    expect(await service.snap(1, { point, trail: false })).toEqual({
      point: [51.1, 13.1],
      distance: 12,
      radius: 300,
    });
    ask.mockResolvedValue([{ locations: [null] }]);
    expect(await service.snap(1, { point, trail: false })).toMatchObject({
      point: null,
    });
  });
});
