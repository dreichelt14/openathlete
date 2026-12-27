import { useIsMobile } from '@/hooks/use-mobile';
import { m } from '@/paraglide/messages';
import { type ComponentProps, useState } from 'react';

import type { CoachRouteDto } from '@openathlete/shared';

import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { ScreenSkeleton } from '../ui/screen-skeleton';
import { PlannerAccess } from './planner-access';
import { RoutePlanner } from './route-planner';
import type { PlannedSession } from './session-preset';
import { SessionSummary } from './session-summary';
import { useSessionPreset } from './use-session-preset';

type Props = {
  session: PlannedSession;
  /** The session's athlete; the signed-in user by default */
  athleteId?: number;
  size?: ComponentProps<typeof Button>['size'];
  /** The route is saved among the user's own by then */
  onPlanned: (route: CoachRouteDto) => void;
};

/**
 * Plans a route for a session, over the page the session is on. Not on a
 * phone: its screen does not fit the map beside the points.
 */
export function PlanRouteButton({ size, onPlanned, ...props }: Props) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  if (isMobile) return null;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={size}
        onClick={() => setOpen(true)}
        data-plan-route
      >
        {m.route_plan_open()}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="flex h-[calc(100vh-40px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[calc(100%-2rem)]"
          // Only the button closes it: a stray key or click would lose the route
          onEscapeKeyDown={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <DialogHeader className="shrink-0 border-b py-3 pr-12 pl-4 md:pr-12 md:pb-3 lg:pl-6">
            <DialogTitle>{m.route_plan_title()}</DialogTitle>
            <DialogDescription className="truncate">
              {props.session.name}
            </DialogDescription>
          </DialogHeader>
          {/* A submit bubbles through the dialog to the form it is opened from */}
          <div
            className="min-h-0 flex-1 overflow-y-auto lg:overflow-hidden"
            onSubmit={(event) => event.stopPropagation()}
          >
            <PlannerAccess
              newTab
              notice={(content) => (
                <div className="max-w-xl space-y-5 p-4 lg:p-6">{content}</div>
              )}
            >
              <SessionPlanner
                {...props}
                onPlanned={(route) => {
                  setOpen(false);
                  onPlanned(route);
                }}
              />
            </PlannerAccess>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SessionPlanner({
  session,
  athleteId,
  onPlanned,
}: Omit<Props, 'size'>) {
  const preset = useSessionPreset(session, athleteId);
  if (!preset) return <ScreenSkeleton />;
  return (
    <RoutePlanner
      className="lg:h-full"
      header={<SessionSummary preset={preset} />}
      initial={preset.settings}
      name={session.name}
      saveLabel={m.route_plan_session_save()}
      saveHint={m.route_plan_session_save_hint()}
      onSaved={onPlanned}
    />
  );
}
