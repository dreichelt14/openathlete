import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { cn } from '@/utils/shadcn';
import type { ReactNode } from 'react';

import type { PlannedRouteDto, RouteMismatch } from '@openathlete/shared';

import { ElevationProfile } from './elevation-profile';
import { SURFACE_STYLES } from './surfaces';

const percent = (value: number, digits = 0) =>
  new Intl.NumberFormat(getLocale(), {
    style: 'percent',
    maximumFractionDigits: digits,
  }).format(value / 100);

type Props = {
  routes: PlannedRouteDto[];
  selected: number;
  onSelect: (index: number) => void;
  /** Climbs were asked for: say whether they match */
  checked: boolean;
  hovered: number | null;
  onHover: (index: number | null) => void;
  /** The buttons at the end */
  children: ReactNode;
};

/** What was planned: the loops to choose from, and the one shown in detail */
export function PlanResult({
  routes,
  selected,
  onSelect,
  checked,
  hovered,
  onHover,
  children,
}: Props) {
  const units = useUnits();
  const route = routes[selected];
  const height = (metres: number | null) =>
    metres === null
      ? '–'
      : `${units.elevation(metres)} ${units.elevationLabel}`;
  const length = (metres: number) =>
    `${units.formatDist(metres)} ${units.distanceUnit}`;

  const mismatchText = ({ kind, value, limit }: RouteMismatch) => {
    switch (kind) {
      case 'ascent_low':
        return m.route_plan_ascent_low({
          value: height(value),
          limit: height(limit),
        });
      case 'ascent_high':
        return m.route_plan_ascent_high({
          value: height(value),
          limit: height(limit),
        });
      case 'grade_high':
        return m.route_plan_grade_high({
          value: percent(value ?? 0, 1),
          limit: percent(limit, 1),
        });
      case 'grade_unknown':
        return m.route_plan_no_altitude();
    }
  };

  const facts: [string, string][] = [
    [m.distance(), length(route.distance)],
    [m.elevation_gain(), height(route.ascent)],
    [m.route_plan_descent(), height(route.descent)],
    [
      m.route_plan_steepest(),
      route.grade === null ? '–' : percent(route.grade, 1),
    ],
  ];

  return (
    <section
      className="space-y-5"
      aria-label={m.training_route()}
      data-route-plan
    >
      {routes.length > 1 && (
        <div
          role="group"
          aria-label={m.route_plan_suggestions()}
          className="grid grid-cols-3 gap-2"
        >
          {routes.map((option, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={i === selected}
              onClick={() => onSelect(i)}
              className={cn(
                'flex min-h-11 flex-col items-center justify-center rounded-md border px-1 py-1.5 text-sm font-medium tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                i === selected
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'hover:border-ring',
              )}
            >
              <span>{length(option.distance)}</span>
              {checked && (
                <span className="text-xs font-normal">
                  {option.mismatches.length
                    ? m.route_plan_differs()
                    : m.route_plan_matches()}
                </span>
              )}
              {option.preferredShare !== null && (
                <span className="text-xs font-normal">
                  {m.route_plan_preferred_short({
                    share: percent(option.preferredShare),
                  })}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {(route.mismatches.length > 0 || route.preferredShare !== null) && (
        <ul className="space-y-1 text-sm">
          {route.mismatches.map((mismatch) => (
            <li key={mismatch.kind} className="text-destructive-foreground">
              {mismatchText(mismatch)}
            </li>
          ))}
          {route.preferredShare !== null && (
            <li>
              {m.route_plan_preferred({
                share: percent(route.preferredShare),
              })}
            </li>
          )}
        </ul>
      )}

      <dl className="grid grid-cols-2 gap-3">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="text-sm text-muted-foreground">{name}</dt>
            <dd className="text-lg font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="space-y-2">
        <h2 className="text-sm font-medium">{m.route_plan_profile()}</h2>
        <ElevationProfile
          points={route.points}
          hovered={hovered}
          onHover={onHover}
        />
      </div>

      {route.surfaces.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-medium">{m.route_plan_ground()}</h2>
          <div
            aria-hidden
            className="flex h-2.5 gap-0.5 overflow-hidden rounded-full"
          >
            {route.surfaces.map(({ group, share }) => (
              <span
                key={group}
                className={SURFACE_STYLES[group].fill}
                style={{ flexGrow: share }}
              />
            ))}
          </div>
          <ul className="space-y-1 text-sm">
            {route.surfaces.map(({ group, share }) => (
              <li key={group} className="flex items-center gap-2">
                <span
                  className={cn(
                    'size-2.5 shrink-0 rounded-full',
                    SURFACE_STYLES[group].fill,
                  )}
                />
                <span className="min-w-0 flex-1">
                  {SURFACE_STYLES[group].label()}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {share < 1 ? `< ${percent(1)}` : percent(share)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">{children}</div>
    </section>
  );
}
