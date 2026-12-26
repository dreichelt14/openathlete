import { useSetTrainingRouteMutation } from '@/api/training-route';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { cn } from '@/utils/shadcn';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import { CoachRouteList } from '../coach-routes/coach-route-list';
import { type PickedRoute, RoutePreview } from '../coach-routes/route-preview';
import { RunList } from '../coach-routes/run-list';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';

type Props = {
  eventId: number;
  /** Someone who coaches also plans with the routes they keep */
  isCoach: boolean;
  open: boolean;
  onClose: () => void;
};

/** Earlier runs with GPS, and a coach's routes: look at one, take its route */
export function TrainingRouteDialog({ open, onClose, ...props }: Props) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent mobileFullscreen className="sm:max-w-xl">
        {/* Mounted with the dialog: it opens on a fresh list */}
        <RoutePicker onClose={onClose} {...props} />
      </DialogContent>
    </Dialog>
  );
}

function RoutePicker({ eventId, isCoach, onClose }: Omit<Props, 'open'>) {
  const [selected, setSelected] = useState<PickedRoute | null>(null);
  const mutation = useSetTrainingRouteMutation();

  const use = (route: PickedRoute) =>
    mutation.mutate(
      {
        eventId,
        body:
          'coachRouteId' in route
            ? { coachRouteId: route.coachRouteId }
            : { activityEventId: route.eventId },
      },
      {
        onSuccess: () => {
          toast.success(m.training_route_saved());
          onClose();
        },
        onError: () => toast.error(m.training_route_failed()),
      },
    );
  const runs = <RunList eventId={eventId} onSelect={setSelected} />;

  return (
    <>
      {selected ? (
        <RoutePreview route={selected}>
          <Button variant="outline" onClick={() => setSelected(null)}>
            {m.onboarding_back()}
          </Button>
          <Button
            isLoading={mutation.isPending}
            onClick={() => use(selected)}
            data-use-route
          >
            {m.training_route_use()}
          </Button>
        </RoutePreview>
      ) : (
        <DialogHeader>
          <DialogTitle>
            {isCoach
              ? m.training_route_choose_any()
              : m.training_route_choose()}
          </DialogTitle>
          <DialogDescription>
            {isCoach ? m.training_route_hint_coach() : m.training_route_hint()}
          </DialogDescription>
        </DialogHeader>
      )}
      {/* Kept while one is looked at, for its filters and place in the list */}
      <div className={cn('min-w-0 space-y-4', selected && 'hidden')}>
        {isCoach ? (
          <Tabs defaultValue="runs" className="gap-4">
            <TabsList className="w-full">
              <TabsTrigger value="runs">{m.training_route_runs()}</TabsTrigger>
              <TabsTrigger value="routes">{m.coach_routes()}</TabsTrigger>
            </TabsList>
            <TabsContent value="runs" className="space-y-4">
              {runs}
            </TabsContent>
            <TabsContent value="routes" className="space-y-3">
              <CoachRouteList onSelect={setSelected} />
              <Button variant="link" className="px-0 max-md:h-11" asChild>
                <Link to={getPath(['dashboard', 'routes'])}>
                  {m.coach_routes_manage()}
                </Link>
              </Button>
            </TabsContent>
          </Tabs>
        ) : (
          runs
        )}
      </div>
    </>
  );
}
