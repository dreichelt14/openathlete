import { useCreatePlannedCoachRouteMutation } from '@/api/coach-route';
import { usePlanRouteMutation, useSnapPointMutation } from '@/api/route-plan';
import { useRoutingServiceQuery } from '@/api/routing-service';
import { NameDialog } from '@/components/clubs/name-dialog';
import { coachRouteError } from '@/components/coach-routes/upload-error';
import { PlaceField } from '@/components/route-planner/place-field';
import { planError } from '@/components/route-planner/plan-error';
import { PlanResult } from '@/components/route-planner/plan-result';
import { PlannerMap } from '@/components/route-planner/planner-map';
import { PlannerOptions } from '@/components/route-planner/planner-options';
import {
  DEFAULT_SETTINGS,
  type InvalidField,
  readSettings,
} from '@/components/route-planner/planner-settings';
import {
  EMPTY_PLANNER,
  END_ID,
  type RouteShape,
  START_ID,
  clickTarget,
  convertsLoop,
  isFixed,
  plannerReducer,
  pointsOf,
  positionsOf,
  shownRoute,
} from '@/components/route-planner/planner-state';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageTitle } from '@/components/ui/page-title';
import { ScreenSkeleton } from '@/components/ui/screen-skeleton';
import { useIsMobile } from '@/hooks/use-mobile';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { cn } from '@/utils/shadcn';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  LocateFixed,
  Plus,
  X,
} from 'lucide-react';
import { type FormEvent, type ReactNode, useReducer, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import {
  COACH_ROUTE_NAME_MAX_LENGTH,
  MAX_LOOP_DISTANCE,
  MAX_WAYPOINTS,
  METERS_PER_FOOT,
  MIN_LOOP_DISTANCE,
  type PlaceDto,
  type PlanRouteInput,
  ROUTE_PLAN_CREDIT,
  type RoutePosition,
} from '@openathlete/shared';

const LIBRARY = getPath(['dashboard', 'routes']);
const CONNECTIONS = `${getPath(['dashboard', 'settings'])}?tab=connectors`;
/** Metres; a point moved less than this was on the way already */
const SNAP_NOTED = 2;

/**
 * Planning a route by hand: for a computer or a tablet, and for users with a
 * key of their own. A phone's screen does not fit the map beside the points.
 */
export function RoutePlannerView() {
  const isMobile = useIsMobile();
  const service = useRoutingServiceQuery();

  if (isMobile) {
    return (
      <Notice text={m.route_plan_phone_hint()}>
        <Button asChild className="max-md:h-11">
          <Link to={LIBRARY}>{m.coach_routes()}</Link>
        </Button>
      </Notice>
    );
  }
  if (service.isPending) return <ScreenSkeleton />;
  if (!service.data) {
    return (
      <Notice text={m.route_key_load_failed()}>
        <Button variant="outline" onClick={() => service.refetch()}>
          {m.offline_retry()}
        </Button>
      </Notice>
    );
  }
  if (service.data.state !== 'connected') {
    return (
      <Notice
        text={
          service.data.state === 'key_rejected'
            ? m.route_key_no_longer_accepted()
            : m.route_plan_needs_key()
        }
      >
        <Button asChild>
          <Link to={CONNECTIONS}>{m.route_plan_set_up_key()}</Link>
        </Button>
      </Notice>
    );
  }
  return <RoutePlanner />;
}

function Notice({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-xl space-y-5 p-4 md:p-8">
      <PageTitle desktopOnly>{m.route_plan_title()}</PageTitle>
      <p className="text-muted-foreground">{text}</p>
      {children}
    </div>
  );
}

function RoutePlanner() {
  const units = useUnits();
  const navigate = useNavigate();
  const planRoute = usePlanRouteMutation();
  const snapPoint = useSnapPointMutation();
  const save = useCreatePlannedCoachRouteMutation();
  const [state, dispatch] = useReducer(plannerReducer, EMPTY_PLANNER);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [invalid, setInvalid] = useState<InvalidField | 'points' | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** About the last click, shown on the map: the form is out of sight then */
  const [note, setNote] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ at: RoutePosition } | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [naming, setNaming] = useState(false);
  /** What the routes shown were asked for */
  const [asked, setAsked] = useState<PlanRouteInput | null>(null);

  const fixed = isFixed(state);
  const route = shownRoute(state);
  const busy = planRoute.isPending;
  const full = state.waypoints.length >= MAX_WAYPOINTS;
  const height = (metres: number) =>
    `${units.elevation(metres)} ${units.elevationLabel}`;
  const length = (metres: number) =>
    `${units.formatDist(metres)} ${units.distanceUnit}`;

  /** Puts a point on the map, and then on the nearest way */
  const place = async (id: number, at: RoutePosition) => {
    dispatch({ type: 'place', id, at });
    setInvalid(null);
    setNote(null);
    try {
      // Not mutate(): its callbacks are dropped once another point is set
      const { point, distance, radius } = await snapPoint.mutateAsync({
        point: at,
        trail: settings.trail,
      });
      if (!point) {
        setNote(m.route_plan_snap_none({ radius: height(radius) }));
        return;
      }
      dispatch({ type: 'snap', id, from: at, to: point });
      if (distance >= SNAP_NOTED)
        setNote(m.route_plan_snapped({ distance: height(distance) }));
    } catch (failure) {
      // The point stays where it is: planning finds the way to it by itself
      setNote(planError(failure));
    }
  };

  const click = (at: RoutePosition) => {
    const id = clickTarget(state);
    if (id === state.nextId && full)
      setNote(m.route_plan_max_waypoints({ max: MAX_WAYPOINTS }));
    else void place(id, at);
  };

  const clickRoute = (at: RoutePosition, routeIndex: number) => {
    const action = { type: 'insert', at, routeIndex } as const;
    if (plannerReducer(state, action) === state) {
      setNote(m.route_plan_max_waypoints({ max: MAX_WAYPOINTS }));
      return;
    }
    setNote(
      convertsLoop(state)
        ? m.route_plan_converted()
        : m.route_plan_waypoint_added(),
    );
    dispatch(action);
  };

  const locate = () => {
    const failed = () => void toast.error(m.route_plan_locate_failed());
    if (!navigator.geolocation) return failed();
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const at: RoutePosition = [coords.latitude, coords.longitude];
      void place(START_ID, at);
      setFocus({ at });
    }, failed);
  };

  const plan = (body: PlanRouteInput) => {
    setError(null);
    setNote(null);
    setHovered(null);
    planRoute.mutate(body, {
      onSuccess: (result) => {
        setAsked(body);
        dispatch({
          type: 'planned',
          plan: result,
          through: body.points.length > 1,
        });
      },
      onError: (failure) => setError(planError(failure)),
    });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const points = positionsOf(state);
    if (!points) {
      setInvalid('points');
      setError(m.route_plan_points_missing());
      return;
    }
    const read = readSettings(
      settings,
      {
        distance: 1 / units.distanceValue(1),
        elevation: units.unitSystem === 'IMPERIAL' ? METERS_PER_FOOT : 1,
      },
      !fixed,
    );
    if ('invalid' in read) {
      setInvalid(read.invalid);
      setError(
        read.invalid === 'distance'
          ? m.route_plan_distance_invalid({
              min: length(MIN_LOOP_DISTANCE),
              max: length(MAX_LOOP_DISTANCE),
            })
          : m.route_plan_number_invalid(),
      );
      return;
    }
    setInvalid(null);
    plan({ ...read.body, points });
  };

  const hint = !state.start.at
    ? m.route_plan_hint_start()
    : state.shape === 'oneway' && !state.end.at
      ? m.route_plan_hint_end()
      : route
        ? m.route_plan_hint_route()
        : m.route_plan_hint_waypoint();

  /** What every address field needs */
  const field = (id: number) => ({
    invalid: invalid === 'points',
    onType: (label: string) => dispatch({ type: 'type', id, label }),
    onPlace: ({ label, point }: PlaceDto) => {
      dispatch({ type: 'place', id, at: point, label });
      setFocus({ at: point });
    },
  });

  return (
    <div className="flex w-full flex-col lg:grid lg:h-[calc(100dvh-1rem)] lg:grid-cols-[22rem_minmax(0,1fr)]">
      <div className="relative h-[45dvh] lg:order-last lg:h-auto">
        <PlannerMap
          className="size-full"
          points={pointsOf(state)}
          route={route}
          stale={state.stale}
          focus={focus}
          hovered={hovered}
          disabled={busy}
          onClick={click}
          onRouteClick={clickRoute}
          onMove={(id, at) => void place(id, at)}
        />
        <p
          role="status"
          className="pointer-events-none absolute top-3 right-3 left-14 mx-auto w-fit max-w-md rounded-md bg-background/95 px-3 py-2 text-sm shadow-md"
          data-planner-note
        >
          {note ?? hint}
        </p>
      </div>

      <div className="min-w-0 space-y-6 p-4 pb-24 lg:overflow-y-auto lg:p-6">
        <div className="space-y-2">
          <Button asChild variant="ghost" size="sm" className="-ml-2">
            <Link to={LIBRARY}>
              <ArrowLeft />
              {m.coach_routes()}
            </Link>
          </Button>
          <PageTitle>{m.route_plan_title()}</PageTitle>
        </div>

        <form className="space-y-6" onSubmit={submit} noValidate>
          <fieldset disabled={busy} className="min-w-0 space-y-6">
            <Shape
              shape={state.shape}
              onChange={(shape) => dispatch({ type: 'shape', shape })}
            />

            <div className="space-y-3">
              <PlaceField
                point={state.start}
                label={m.route_plan_start()}
                {...field(START_ID)}
              >
                <Button
                  variant="outline"
                  size="icon"
                  type="button"
                  aria-label={m.route_plan_locate()}
                  title={m.route_plan_locate()}
                  onClick={locate}
                >
                  <LocateFixed />
                </Button>
              </PlaceField>

              <fieldset className="min-w-0 space-y-2">
                <legend className="mb-1.5 text-sm font-medium">
                  {m.route_plan_waypoints()}
                </legend>
                {state.waypoints.length > 0 && (
                  <ol className="space-y-2">
                    {state.waypoints.map(({ id, ...point }, i) => {
                      const name = m.route_plan_waypoint({ number: i + 1 });
                      return (
                        <li key={id} className="flex gap-2">
                          <span
                            aria-hidden
                            className="w-5 shrink-0 pt-2 text-sm text-muted-foreground tabular-nums"
                          >
                            {i + 1}
                          </span>
                          <PlaceField
                            point={{ id, ...point }}
                            label={name}
                            hideLabel
                            {...field(id)}
                          >
                            <PointButton
                              label={m.monitoring_move_up({ name })}
                              disabled={i === 0}
                              onClick={() =>
                                dispatch({ type: 'move', id, by: -1 })
                              }
                            >
                              <ArrowUp />
                            </PointButton>
                            <PointButton
                              label={m.monitoring_move_down({ name })}
                              disabled={i === state.waypoints.length - 1}
                              onClick={() =>
                                dispatch({ type: 'move', id, by: 1 })
                              }
                            >
                              <ArrowDown />
                            </PointButton>
                            <PointButton
                              label={`${m.remove()}: ${name}`}
                              onClick={() => dispatch({ type: 'remove', id })}
                            >
                              <X />
                            </PointButton>
                          </PlaceField>
                        </li>
                      );
                    })}
                  </ol>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={full}
                  onClick={() => dispatch({ type: 'add' })}
                >
                  <Plus />
                  {m.route_plan_add_waypoint()}
                </Button>
              </fieldset>

              {state.shape === 'oneway' && (
                <PlaceField
                  point={state.end}
                  label={m.route_plan_end()}
                  {...field(END_ID)}
                />
              )}
            </div>

            {fixed ? (
              <p className="text-sm text-muted-foreground">
                {m.route_plan_distance_from_points()}
              </p>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="route-distance">
                  {m.distance()} ({units.distanceUnit})
                </Label>
                <Input
                  id="route-distance"
                  inputMode="decimal"
                  value={settings.distance}
                  aria-invalid={invalid === 'distance'}
                  onChange={(event) =>
                    setSettings({ ...settings, distance: event.target.value })
                  }
                />
              </div>
            )}

            <PlannerOptions
              settings={settings}
              onChange={setSettings}
              invalid={invalid === 'points' ? null : invalid}
              fixed={fixed}
            />
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-destructive-foreground">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" isLoading={busy}>
            {fixed ? m.route_plan_calculate() : m.route_plan_suggest()}
          </Button>
        </form>

        {state.plan && route && asked && (
          <div className={cn('space-y-4 border-t pt-6', busy && 'opacity-50')}>
            {state.stale && (
              <p role="status" className="text-sm font-medium">
                {m.route_plan_stale()}
              </p>
            )}
            <PlanResult
              routes={state.plan.routes}
              selected={state.selected}
              onSelect={(index) => {
                setHovered(null);
                dispatch({ type: 'select', index });
              }}
              checked={
                asked.terrain !== 'any' ||
                asked.minAscent !== undefined ||
                asked.maxAscent !== undefined ||
                asked.maxGrade !== undefined
              }
              hovered={hovered}
              onHover={setHovered}
            >
              <Button
                disabled={state.stale || busy}
                onClick={() => setNaming(true)}
              >
                {m.route_plan_save()}
              </Button>
              {!state.through && (
                <Button
                  variant="outline"
                  disabled={state.stale || busy}
                  onClick={() => plan({ ...asked, seed: state.plan?.nextSeed })}
                >
                  {m.route_plan_more()}
                </Button>
              )}
            </PlanResult>
          </div>
        )}
        <p className="text-xs text-muted-foreground">{ROUTE_PLAN_CREDIT}</p>
      </div>

      {route && (
        <NameDialog
          open={naming}
          onClose={() => setNaming(false)}
          onSubmit={(name) =>
            save.mutate(
              { name, points: route.points },
              {
                onSuccess: () => {
                  toast.success(m.coach_routes_saved({ count: 1 }));
                  navigate(LIBRARY);
                },
                onError: (failure) => toast.error(coachRouteError(failure)),
              },
            )
          }
          title={m.route_plan_save()}
          label={m.name()}
          submitLabel={m.save()}
          maxLength={COACH_ROUTE_NAME_MAX_LENGTH}
          defaultValue={
            state.shape === 'loop'
              ? m.route_plan_loop_name({ distance: length(route.distance) })
              : m.route_plan_route_name({ distance: length(route.distance) })
          }
          isLoading={save.isPending}
        />
      )}
    </div>
  );
}

function PointButton({
  label,
  ...props
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="w-7"
      aria-label={label}
      title={label}
      {...props}
    />
  );
}

function Shape({
  shape,
  onChange,
}: {
  shape: RouteShape;
  onChange: (shape: RouteShape) => void;
}) {
  const options = [
    ['loop', m.route_plan_loop(), m.route_plan_loop_hint()],
    ['oneway', m.route_plan_oneway(), m.route_plan_oneway_hint()],
  ] as const;
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">
        {m.route_plan_shape()}
      </legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map(([value, label, hint]) => (
          <label
            key={value}
            className="relative cursor-pointer rounded-md border px-3 py-2 text-center text-sm font-medium has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
          >
            <input
              type="radio"
              name="route-shape"
              className="sr-only"
              checked={shape === value}
              onChange={() => onChange(value)}
            />
            {label}
            <span className="block text-xs font-normal">{hint}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
