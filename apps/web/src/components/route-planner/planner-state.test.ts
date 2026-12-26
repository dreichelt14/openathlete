import { describe, expect, it } from 'vitest';

import {
  type PlannedRouteDto,
  type RoutePlanDto,
  type RoutePoint,
  type RoutePosition,
} from '@openathlete/shared';

import {
  EMPTY_PLANNER,
  END_ID,
  type PlannerAction,
  START_ID,
  clickTarget,
  convertsLoop,
  nearestOnLine,
  parsePosition,
  plannerReducer,
  positionsOf,
} from './planner-state';

const run = (...actions: PlannerAction[]) =>
  actions.reduce(plannerReducer, EMPTY_PLANNER);
const place = (id: number, at: RoutePosition): PlannerAction => ({
  type: 'place',
  id,
  at,
});

/** Eleven points, evenly spaced along the equator */
const points = Array.from({ length: 11 }, (_, i): RoutePoint => [
  0,
  i / 100,
  0,
]);
const plan = (waypoints: number[] = []): RoutePlanDto => ({
  routes: [
    { points, waypoints } as PlannedRouteDto,
    { points, waypoints } as PlannedRouteDto,
  ],
  compared: 2,
  nextSeed: 3,
});

describe('the route planner', () => {
  it('reads coordinates typed in place of an address', () => {
    expect(parsePosition('51.05, 13.73')).toEqual([51.05, 13.73]);
    expect(parsePosition('99, 13')).toBeNull();
    expect(parsePosition('Main Street 5, 01067')).toBeNull();
  });

  it('sets the start, then the finish, then waypoints by clicks', () => {
    let state = run({ type: 'shape', shape: 'oneway' });
    expect(clickTarget(state)).toBe(START_ID);
    state = plannerReducer(state, place(START_ID, [1, 1]));
    expect(clickTarget(state)).toBe(END_ID);
    expect(positionsOf(state)).toBeNull();
    state = plannerReducer(state, place(END_ID, [3, 3]));
    state = plannerReducer(state, place(clickTarget(state), [2, 2]));
    expect(positionsOf(state)).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
    ]);
  });

  it('leads a loop with waypoints back to its start', () => {
    expect(positionsOf(run(place(START_ID, [1, 1])))).toEqual([[1, 1]]);
    expect(positionsOf(run(place(START_ID, [1, 1]), place(3, [2, 2])))).toEqual(
      [
        [1, 1],
        [2, 2],
        [1, 1],
      ],
    );
  });

  it('ignores an answer about a place the point has left', () => {
    const from: RoutePosition = [1, 1];
    const snap: PlannerAction = {
      type: 'snap',
      id: START_ID,
      from,
      to: [1, 1.1],
    };
    expect(run(place(START_ID, from), snap).start.at).toEqual([1, 1.1]);
    expect(
      run(place(START_ID, from), place(START_ID, [5, 5]), snap).start.at,
    ).toEqual([5, 5]);
  });

  it('keeps the shape of a suggested loop when a point is inserted', () => {
    const suggested = run(place(START_ID, [0, 0]), {
      type: 'planned',
      plan: plan(),
      through: false,
    });
    expect(convertsLoop(suggested)).toBe(true);
    const state = plannerReducer(suggested, {
      type: 'insert',
      at: [0, 0.05],
      routeIndex: 5,
    });
    // The anchor at half of the loop is where the click was
    expect(state.waypoints.map(({ routeIndex }) => routeIndex)).toEqual([
      3, 5, 8,
    ]);
    expect(state.plan?.routes).toHaveLength(1);
    expect(state.stale).toBe(true);
    expect(convertsLoop(state)).toBe(false);
  });

  it('inserts between the waypoints the click was between', () => {
    const state = run(
      place(START_ID, [0, 0]),
      place(3, [0, 0.02]),
      place(4, [0, 0.08]),
      { type: 'planned', plan: plan([0, 2, 8, 10]), through: true },
      { type: 'insert', at: [0, 0.05], routeIndex: 5 },
    );
    expect(state.waypoints.map(({ id }) => id)).toEqual([3, 5, 4]);
  });

  it('allows no more than twenty waypoints', () => {
    const state = run(
      ...Array.from({ length: 25 }, (): PlannerAction => ({ type: 'add' })),
    );
    expect(state.waypoints).toHaveLength(20);
  });

  it('takes a click near the line as one on it', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ];
    expect(nearestOnLine(line, { x: 25, y: 5 }, 12)).toEqual({
      x: 25,
      y: 0,
      index: 0.25,
    });
    expect(nearestOnLine(line, { x: 25, y: 20 }, 12)).toBeNull();
  });
});
