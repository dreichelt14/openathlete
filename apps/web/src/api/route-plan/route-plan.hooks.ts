import { useMutation, useQueryClient } from '@tanstack/react-query';

import { routingServiceStatusKey } from '../routing-service';
import { RoutePlanAPI } from './route-plan.api';

/**
 * Every call costs the user requests: none is repeated by itself. Afterwards
 * less is left on the key, or it turned out not to work any more.
 */
function useRoutePlanMutation<TArgs, TResult>(
  mutationFn: (args: TArgs) => Promise<TResult>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    retry: false,
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: routingServiceStatusKey,
      });
    },
  });
}

export const usePlanRouteMutation = () =>
  useRoutePlanMutation(RoutePlanAPI.plan);

export const useSnapPointMutation = () =>
  useRoutePlanMutation(RoutePlanAPI.snap);

export const useSearchPlacesMutation = () =>
  useRoutePlanMutation(RoutePlanAPI.places);
