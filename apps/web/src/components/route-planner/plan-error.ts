import { m } from '@/paraglide/messages';
import { isAxiosError } from 'axios';

import { ROUTING_ERROR } from '@openathlete/shared';

/** Why the service did not plan, in words of someone who runs */
export function planError(error: unknown): string {
  const response = isAxiosError(error) ? error.response : undefined;
  switch (response?.data?.message) {
    case ROUTING_ERROR.noWay:
      return m.route_plan_error_no_way();
    case ROUTING_ERROR.exhausted:
      return m.route_plan_error_day();
    case ROUTING_ERROR.keyRequired:
      return m.route_key_no_longer_accepted();
    case ROUTING_ERROR.unavailable:
      return m.route_key_unavailable();
  }
  // Also the app's own limit
  if (response?.status === 429) return m.route_plan_error_fast();
  return m.route_key_failed();
}
