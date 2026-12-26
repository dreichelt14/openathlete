import { m } from '@/paraglide/messages';
import { RoutePlannerView } from '@/views/dashboard/route-planner-view';

export function RoutePlannerPage() {
  return (
    <>
      <title>{m.route_plan_title()}</title>
      <RoutePlannerView />
    </>
  );
}
