import {
  TrainingRouteAPI,
  useGetTrainingRouteQuery,
  useRemoveTrainingRouteMutation,
  useSetTrainingRouteMutation,
} from '@/api/training-route';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { isCapacitor } from '@/utils/capacitor';
import { downloadFile } from '@/utils/csv';
import { getDateLocale } from '@/utils/locales';
import { shareFile } from '@/utils/share-file';
import { Download, MapPinned, Share2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { type PickedRoute, routeSource } from '../coach-routes/picked-route';
import { useRouteFacts } from '../coach-routes/use-route-facts';
import { Map } from '../map/map';
import {
  EditRouteButton,
  PlanRouteButton,
} from '../route-planner/plan-route-button';
import type { PlannedSession } from '../route-planner/session-preset';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Skeleton } from '../ui/skeleton';
import { activityFileName } from './activity-file-name';
import { TrainingRouteDialog } from './training-route-dialog';

type Props = {
  eventId: number;
  /** Whose session it is */
  athleteId: number;
  /** What a new route is planned from */
  session: PlannedSession;
};

/** Where to run a session: an earlier run, a kept route, or one planned now */
export function TrainingRouteCard({ eventId, athleteId, session }: Props) {
  const facts = useRouteFacts();
  const native = isCapacitor();
  const [choosing, setChoosing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const {
    data: route,
    isPending,
    isError,
    refetch,
  } = useGetTrainingRouteQuery(eventId);
  const saving = useSetTrainingRouteMutation();
  const removal = useRemoveTrainingRouteMutation();
  const polyline = useMemo(
    () => route?.points.map(([lat, lon]) => [lat, lon]),
    [route],
  );

  const use = (picked: PickedRoute) =>
    saving.mutate(
      { eventId, body: routeSource(picked) },
      {
        onSuccess: () => {
          toast.success(m.training_route_saved());
          setChoosing(false);
        },
        onError: () => toast.error(m.training_route_failed()),
      },
    );
  const plan = (
    <PlanRouteButton session={session} athleteId={athleteId} onPlanned={use} />
  );

  // The web view of the apps has no download folder: the share sheet takes the
  // file there, to Garmin Connect for example
  const exportGpx = async () => {
    if (!route) return;
    setExporting(true);
    try {
      const name = activityFileName(
        { name: route.name, startDate: route.recordedAt ?? new Date() },
        'gpx',
      );
      const blob = await TrainingRouteAPI.getRouteGpx(eventId);
      if (native) {
        await shareFile(new File([blob], name, { type: blob.type }), {
          title: name,
        });
      } else {
        downloadFile(name, blob);
      }
    } catch {
      toast.error(
        native ? m.file_export_failed() : m.activity_gpx_download_failed(),
      );
    } finally {
      setExporting(false);
    }
  };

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
                {facts({ ...route, source: null })}
              </p>
              <p className="text-sm break-words text-muted-foreground">
                {[
                  route.recordedAt
                    ? m.training_route_from({
                        name: route.name,
                        date: new Date(route.recordedAt).toLocaleDateString(
                          getDateLocale(getLocale()),
                          { day: 'numeric', month: 'short', year: 'numeric' },
                        ),
                      })
                    : route.name,
                  route.source,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                isLoading={exporting}
                onClick={exportGpx}
                data-route-gpx
              >
                {native ? <Share2 /> : <Download />}
                {native
                  ? m.share_file_format({ format: 'GPX' })
                  : m.activity_gpx_download()}
              </Button>
              <Button variant="outline" onClick={() => setChoosing(true)}>
                {m.training_route_change()}
              </Button>
              {route.editable && (
                <EditRouteButton
                  basedOn={{ eventId }}
                  name={route.name}
                  session={session}
                  onPlanned={use}
                />
              )}
              {plan}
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
              {m.training_route_hint_any()}
            </p>
            <div className="grid gap-2 md:grid-cols-2">
              <Button
                variant="outline"
                onClick={() => setChoosing(true)}
                data-choose-route
              >
                <MapPinned />
                {m.training_route_choose_any()}
              </Button>
              {plan}
            </div>
          </>
        )}
      </CardContent>
      <TrainingRouteDialog
        owner={{ eventId }}
        open={choosing}
        onClose={() => setChoosing(false)}
        isSaving={saving.isPending}
        manageLink
        onUse={use}
      />
    </Card>
  );
}
