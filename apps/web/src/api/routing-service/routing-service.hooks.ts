import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { RoutingServiceStatusDto } from '@openathlete/shared';

import { RoutingServiceAPI } from './routing-service.api';

const statusKey = ['RoutingServiceAPI.status'];

export const useRoutingServiceQuery = () =>
  useQuery({ queryKey: statusKey, queryFn: RoutingServiceAPI.status });

/** Every change answers with the connection as it is now */
function useRoutingServiceMutation<TArgs>(
  mutationFn: (args: TArgs) => Promise<RoutingServiceStatusDto>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onMutate: () => queryClient.cancelQueries({ queryKey: statusKey }),
    onSuccess: (status) => queryClient.setQueryData(statusKey, status),
  });
}

export const useSaveRoutingKeyMutation = () =>
  useRoutingServiceMutation(RoutingServiceAPI.save);

export const useRefreshRoutingServiceMutation = () =>
  useRoutingServiceMutation<void>(RoutingServiceAPI.refresh);

export const useRemoveRoutingKeyMutation = () =>
  useRoutingServiceMutation<void>(RoutingServiceAPI.remove);
