import { eventKeys } from '@/api/event/event.keys';
import { invalidateTrainingLoadQueries } from '@/api/training-load/training-load.keys';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { EventDraft } from '@openathlete/shared';

import { EventDraftAPI } from './event-draft.api';
import { eventDraftKeys } from './event-draft.keys';

export const useEventDraftsQuery = (athleteId: number, enabled = true) =>
  useQuery({
    queryKey: eventDraftKeys.list(athleteId),
    queryFn: () => EventDraftAPI.list(athleteId),
    enabled,
  });

const useInvalidateDrafts = (athleteId: number) => {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({ queryKey: eventDraftKeys.list(athleteId) });
};

export const useCreateEventDraftMutation = (athleteId: number) => {
  const invalidate = useInvalidateDrafts(athleteId);
  return useMutation({
    mutationFn: EventDraftAPI.create,
    onSuccess: invalidate,
  });
};

export const useUpdateEventDraftMutation = (athleteId: number) => {
  const queryClient = useQueryClient();
  const queryKey = eventDraftKeys.list(athleteId);
  return useMutation({
    mutationFn: EventDraftAPI.update,
    // A dropped card stays where it was dropped
    onMutate: async ({ eventDraftId, content }) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<EventDraft[]>(queryKey);
      queryClient.setQueryData<EventDraft[]>(queryKey, (drafts) =>
        drafts?.map((draft) =>
          draft.eventDraftId === eventDraftId ? { ...draft, content } : draft,
        ),
      );
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context) queryClient.setQueryData(queryKey, context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
};

export const useDeleteEventDraftMutation = (athleteId: number) => {
  const invalidate = useInvalidateDrafts(athleteId);
  return useMutation({
    mutationFn: EventDraftAPI.delete,
    onSuccess: invalidate,
  });
};

/** Drafts become sessions: both lists change, and the load they plan */
export const usePublishEventDraftsMutation = (athleteId: number) => {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateDrafts(athleteId);
  return useMutation({
    mutationFn: (eventDraftIds: number[]) =>
      EventDraftAPI.publish({ athleteId, eventDraftIds }),
    onSettled: () => {
      void invalidate();
      void queryClient.invalidateQueries({ queryKey: [eventKeys.getMyEvents] });
      invalidateTrainingLoadQueries(queryClient);
    },
  });
};
