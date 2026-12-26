import {
  MAX_WAYPOINTS,
  type PlannedRouteDto,
  type RoutePlanDto,
  type RoutePoint,
  type RoutePosition,
} from '@openathlete/shared';

export type RouteShape = 'loop' | 'oneway';

export interface PlannerPoint {
  id: number;
  /** What the field shows: an address, a coordinate, or what was typed */
  label: string;
  /** Null until a place was chosen */
  at: RoutePosition | null;
  /** Where it lies on the route shown, when it does */
  routeIndex: number | null;
}

export interface PlannerState {
  shape: RouteShape;
  start: PlannerPoint;
  end: PlannerPoint;
  waypoints: PlannerPoint[];
  /** The id the next waypoint gets */
  nextId: number;
  plan: RoutePlanDto | null;
  /** Whether the plan leads through given points, not suggested loops */
  through: boolean;
  selected: number;
  /** The points changed since */
  stale: boolean;
}

export type PlannerAction =
  | { type: 'shape'; shape: RouteShape }
  | { type: 'type'; id: number; label: string }
  | { type: 'place'; id: number; at: RoutePosition; label?: string }
  | { type: 'snap'; id: number; from: RoutePosition; to: RoutePosition }
  | { type: 'add' }
  | { type: 'remove'; id: number }
  | { type: 'move'; id: number; by: 1 | -1 }
  | { type: 'insert'; at: RoutePosition; routeIndex: number }
  | { type: 'planned'; plan: RoutePlanDto; through: boolean }
  | { type: 'select'; index: number };

export const START_ID = 1;
export const END_ID = 2;

const emptyPoint = (id: number): PlannerPoint => ({
  id,
  label: '',
  at: null,
  routeIndex: null,
});

export const EMPTY_PLANNER: PlannerState = {
  shape: 'loop',
  start: emptyPoint(START_ID),
  end: emptyPoint(END_ID),
  waypoints: [],
  nextId: END_ID + 1,
  plan: null,
  through: false,
  selected: 0,
  stale: false,
};

export const positionLabel = ([lat, lon]: RoutePosition) =>
  `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

/** "51.05, 13.73" typed in place of an address */
export function parsePosition(text: string): RoutePosition | null {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(
    text,
  );
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}

/** Whether the route follows given points, or loops are suggested */
export const isFixed = ({ shape, waypoints }: PlannerState) =>
  shape === 'oneway' || waypoints.length > 0;

/** Every point in order, the ones of the current shape only */
export const pointsOf = ({ shape, start, end, waypoints }: PlannerState) =>
  shape === 'loop' ? [start, ...waypoints] : [start, ...waypoints, end];

/** What to ask the planner for, or null while a point has no place yet */
export function positionsOf(state: PlannerState): RoutePosition[] | null {
  const points = pointsOf(state);
  if (state.shape === 'loop' && state.waypoints.length)
    points.push(state.start);
  const positions = points.flatMap(({ at }) => (at ? [at] : []));
  return positions.length === points.length ? positions : null;
}

/** Which point a click beside the route sets: the first one missing */
export function clickTarget({ shape, start, end, nextId }: PlannerState) {
  if (!start.at) return START_ID;
  if (shape === 'oneway' && !end.at) return END_ID;
  return nextId;
}

export const shownRoute = ({ plan, selected }: PlannerState) =>
  plan?.routes[selected] ?? null;

const EARTH = 6_371_000;
const RAD = Math.PI / 180;

/** Metres from the start of the route to each of its points */
export function routeDistances(points: RoutePoint[]): number[] {
  let total = 0;
  return points.map(([lat, lon], i) => {
    if (i) {
      const [lat0, lon0] = points[i - 1];
      const h =
        Math.sin(((lat - lat0) * RAD) / 2) ** 2 +
        Math.cos(lat0 * RAD) *
          Math.cos(lat * RAD) *
          Math.sin(((lon - lon0) * RAD) / 2) ** 2;
      total += 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
    }
    return total;
  });
}

type Pixel = { x: number; y: number };

/**
 * The spot of a line on screen nearest to a click, as a position between two
 * of its points; null when the click was too far off to mean the line.
 */
export function nearestOnLine(line: Pixel[], click: Pixel, tolerance: number) {
  let nearest: (Pixel & { index: number }) | null = null;
  let least = tolerance;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const dx = line[i].x - a.x;
    const dy = line[i].y - a.y;
    const along =
      ((click.x - a.x) * dx + (click.y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const t = Math.min(1, Math.max(0, along));
    const spot = { x: a.x + t * dx, y: a.y + t * dy };
    const gap = Math.hypot(click.x - spot.x, click.y - spot.y);
    if (gap < least) {
      least = gap;
      nearest = { ...spot, index: i - 1 + t };
    }
  }
  return nearest;
}

/** Where a suggested loop is held in shape once it is made of waypoints */
const ANCHORS = [0.25, 0.5, 0.75];
/** An anchor closer to the new point than this part of the loop is left out */
const ANCHOR_GAP = 0.12;

/**
 * The points that keep a loop's shape around a new one. With the new point
 * alone the route would only run there and back.
 */
function loopAnchors(route: PlannedRouteDto, routeIndex: number) {
  const at = routeDistances(route.points);
  const total = at.at(-1) ?? 0;
  const low = Math.floor(routeIndex);
  const here =
    at[low] + (routeIndex - low) * ((at[low + 1] ?? at[low]) - at[low]);
  return ANCHORS.flatMap((share) => {
    const index = at.findIndex((metres) => metres >= share * total);
    if (Math.abs(at[index] - here) <= ANCHOR_GAP * total) return [];
    const [lat, lon] = route.points[index];
    return [{ at: [lat, lon] as RoutePosition, routeIndex: index }];
  });
}

/** Whether a click on the route first turns the loop into waypoints */
export const convertsLoop = ({ plan, through, waypoints }: PlannerState) =>
  plan !== null &&
  !through &&
  !waypoints.some(({ routeIndex }) => routeIndex !== null);

function insert(
  state: PlannerState,
  at: RoutePosition,
  routeIndex: number,
): PlannerState {
  const route = shownRoute(state);
  if (!state.plan || !route) return state;
  const converts = convertsLoop(state);
  const added = [
    { at, routeIndex },
    ...(converts ? loopAnchors(route, routeIndex) : []),
  ]
    .sort((a, b) => a.routeIndex - b.routeIndex)
    .map((point, i) => ({
      ...point,
      id: state.nextId + i,
      label: positionLabel(point.at),
    }));
  const { waypoints } = state;
  if (waypoints.length + added.length > MAX_WAYPOINTS) return state;

  let position = 0;
  if (!converts) {
    position = waypoints.findIndex(
      (point) => point.routeIndex !== null && point.routeIndex > routeIndex,
    );
    if (position < 0)
      position =
        waypoints.map((point) => point.routeIndex !== null).lastIndexOf(true) +
        1;
  }
  return {
    ...state,
    waypoints: [
      ...waypoints.slice(0, position),
      ...added,
      ...waypoints.slice(position),
    ],
    nextId: state.nextId + added.length,
    // The positions are about the loop clicked on only
    plan: { ...state.plan, routes: [route] },
    selected: 0,
    stale: true,
  };
}

function updatePoint(
  state: PlannerState,
  id: number,
  change: Partial<PlannerPoint>,
): PlannerState {
  const update = (point: PlannerPoint) =>
    point.id === id ? { ...point, ...change } : point;
  return {
    ...state,
    start: update(state.start),
    end: update(state.end),
    waypoints: state.waypoints.map(update),
    stale: true,
  };
}

function addWaypoint(
  state: PlannerState,
  change: Partial<PlannerPoint>,
): PlannerState {
  if (state.waypoints.length >= MAX_WAYPOINTS) return state;
  return {
    ...state,
    waypoints: [...state.waypoints, { ...emptyPoint(state.nextId), ...change }],
    nextId: state.nextId + 1,
    stale: true,
  };
}

export function plannerReducer(
  state: PlannerState,
  action: PlannerAction,
): PlannerState {
  switch (action.type) {
    case 'shape':
      return action.shape === state.shape
        ? state
        : { ...state, shape: action.shape, stale: true };
    case 'type':
      return updatePoint(state, action.id, {
        label: action.label,
        at: parsePosition(action.label),
      });
    case 'place': {
      const change = {
        at: action.at,
        label: action.label ?? positionLabel(action.at),
      };
      return action.id === state.nextId
        ? addWaypoint(state, change)
        : updatePoint(state, action.id, change);
    }
    case 'snap': {
      // Moved again, or already planned with, while the answer was on its way
      const point = [state.start, state.end, ...state.waypoints].find(
        ({ id }) => id === action.id,
      );
      if (point?.at !== action.from || (state.plan && !state.stale))
        return state;
      return updatePoint(state, action.id, {
        at: action.to,
        label: positionLabel(action.to),
      });
    }
    case 'add':
      return addWaypoint(state, {});
    case 'remove':
      return {
        ...state,
        waypoints: state.waypoints.filter(({ id }) => id !== action.id),
        stale: true,
      };
    case 'move': {
      const from = state.waypoints.findIndex(({ id }) => id === action.id);
      const to = from + action.by;
      if (from < 0 || to < 0 || to >= state.waypoints.length) return state;
      const waypoints = [...state.waypoints];
      [waypoints[from], waypoints[to]] = [waypoints[to], waypoints[from]];
      return { ...state, waypoints, stale: true };
    }
    case 'insert':
      return insert(state, action.at, action.routeIndex);
    case 'planned': {
      const { plan, through } = action;
      const indexes = plan.routes[0]?.waypoints ?? [];
      return {
        ...state,
        plan,
        through,
        selected: 0,
        stale: false,
        waypoints: state.waypoints.map((point, i) => ({
          ...point,
          routeIndex: through ? (indexes[i + 1] ?? null) : null,
        })),
      };
    }
    case 'select':
      return { ...state, selected: action.index };
  }
}
