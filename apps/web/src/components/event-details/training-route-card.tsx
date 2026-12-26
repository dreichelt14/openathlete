import {
  useGetTrainingRouteQuery,
  useRemoveTrainingRouteMutation,
} from '@/api/training-route';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getDateLocale } from '@/utils/locales';
import { MapPinned } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Map } from '../map/map';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Skeleton } from '../ui/skeleton';
import { TrainingRouteDialog } from './training-route-dialog';

/** Where to run a planned session, taken from an earlier run */
export function TrainingRouteCard({ eventId }: { eventId: number }) {
  const units = useUnits();
  const [choosing, setChoosing] = useState(false);
  const {
    data: route,
    isPending,
    isError,
    refetch,
  } = useGetTrainingRouteQuery(eventId);
  const removal = useRemoveTrainingRouteMutation();
  const polyline = useMemo(
    () => route?.points.map(([lat, lon]) => [lat, lon]),
    [route],
  );

  return (
    <Card data-training-route>
      <CardHeader>
        <CardTitle>{m.training_route()}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {isPending ? (
          <Skeleton className="h-12 w-full" />
        ) : isError ? (
          <>
            <p className="text-sm text-muted-foreground">
              {m.training_route_load_failed()}
            </p>
            <Button variant="outline" onClick={() => refetch()}>
              {m.offline_retry()}
            </Button>
          </>
        ) : route && polyline ? (
          <>
            <Map
              className="h-56 w-full rounded-md md:h-72"
              polyline={polyline}
            />
            <div className="space-y-1">
              <p className="font-medium tabular-nums">
                {units.formatDist(route.distance)} {units.distanceUnit} ·{' '}
                {units.elevation(route.elevationGain)} {units.elevationLabel} ↑
              </p>
              <p className="text-sm break-words text-muted-foreground">
                {[
                  m.training_route_from({
                    name: route.name,
                    date: new Date(route.recordedAt).toLocaleDateString(
                      getDateLocale(getLocale()),
                      { day: 'numeric', month: 'short', year: 'numeric' },
                    ),
                  }),
                  route.source,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setChoosing(true)}>
                {m.training_route_change()}
              </Button>
              <Button
                variant="ghost"
                isLoading={removal.isPending}
                onClick={() =>
                  removal.mutate(eventId, {
                    onSuccess: () => toast.success(m.training_route_removed()),
                    onError: () => toast.error(m.training_route_failed()),
                  })
                }
              >
                {m.remove()}
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {m.training_route_hint()}
            </p>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => setChoosing(true)}
              data-choose-route
            >
              <MapPinned />
              {m.training_route_choose()}
            </Button>
          </>
        )}
      </CardContent>
      <TrainingRouteDialog
        eventId={eventId}
        open={choosing}
        onClose={() => setChoosing(false)}
      />
    </Card>
  );
}
