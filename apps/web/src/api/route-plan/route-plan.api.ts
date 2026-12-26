import client, { routes } from '@/utils/axios';

import type {
  PlaceDto,
  PlanRouteInput,
  RoutePlanDto,
  SnapPointDto,
  SnappedPointDto,
} from '@openathlete/shared';

export class RoutePlanAPI {
  static async plan(body: PlanRouteInput): Promise<RoutePlanDto> {
    const res = await client.post(routes.routePlan.root, body);
    return res.data;
  }

  static async snap(body: SnapPointDto): Promise<SnappedPointDto> {
    const res = await client.post(routes.routePlan.snap, body);
    return res.data;
  }

  static async places(text: string): Promise<PlaceDto[]> {
    const res = await client.get(routes.routePlan.places, { params: { text } });
    return res.data;
  }
}
