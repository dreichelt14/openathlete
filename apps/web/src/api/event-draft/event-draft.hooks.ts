import { eventKeys } from '@/api/event/event.keys';
import { invalidateTrainingLoadQueries } from '@/api/training-load/training-load.keys';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { EventDraft } from '@openathlete/shared';

import { EventDraftAPI } from './event-draft.api';
import { eventDraftKeys } from './event-draft.keys';

/** How soon a coach sees what another one drafts */
const REFRESH_MS = 10_000;

export const useEventDraftsQuery = (athleteId: number, enabled = true) => {
  const queryClient = useQueryClient();
  const queryKey = eventDraftKeys.list(athleteId);
  return useQuery({
    queryKey,
    queryFn: async () => {
      const drafts = await EventDraftAPI.list(athleteId);
      const ids = new Set(drafts.map(({ eventDraftId }) => eventDraftId));
      const before = queryClient.getQueryData<EventDraft[]>(queryKey);
      // Gone: another coach may have published it
      if (before?.some(({ eventDraftId }) => !ids.has(eventDraftId))) {
        void queryClient.invalidateQueries({
          queryKey: [eventKeys.getMyEvents],
        });
      }
      return drafts;
    },
    enabled,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: 'always',
  });
};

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
    // Its new updatedAt at once: the next change builds on this one
    onSuccess: (saved) =>
      queryClient.setQueryData<EventDraft[]>(queryKey, (drafts) =>
        drafts?.map((draft) =>
          draft.eventDraftId === saved.eventDraftId ? saved : draft,
        ),
      ),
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
