import { EventAPI, usePlanForAthletesMutation } from '@/api/event';
import { useShiftActions } from '@/components/calendar/hooks/use-shift-actions';
import { undoable } from '@/components/calendar/utils/undo';
import { toastMissingTargets } from '@/components/missing-targets/toast-missing-targets';
import { m } from '@/paraglide/messages';
import { DragEndEvent } from '@dnd-kit/core';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Event } from '@openathlete/shared';

import { BoardCell, dropOf } from './board';

/** Moves or copies the dropped session, with an Undo in the toast */
export function useBoardDrop(athletes: { athleteId: number; name: string }[]) {
  const queryClient = useQueryClient();
  const { move } = useShiftActions();
  const planMutation = usePlanForAthletesMutation();

  return async ({ active, over }: DragEndEvent) => {
    const event = active.data.current?.event as Event | undefined;
    const cell = over?.data.current?.cell as BoardCell | undefined;
    const drop = event && cell && dropOf(event, cell);
    if (!drop) return;

    if (drop.kind === 'move') {
      await move([event.eventId], drop.offsetDays);
      return;
    }
    try {
      const { batchId } = await planMutation.mutateAsync({
        source: { kind: 'events', eventIds: [event.eventId] },
        athleteIds: [drop.athleteId],
        date: drop.date,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      const target = athletes.find((a) => a.athleteId === drop.athleteId);
      undoable(
        m.side_by_side_copied({
          session: event.name,
          athlete: target?.name ?? '',
        }),
        async () => {
          await EventAPI.undoBatch(batchId);
          await queryClient.invalidateQueries();
        },
      );
    } catch (error) {
      if (!toastMissingTargets(error))
        toast.error(m.plan_for_athletes_failed());
    }
  };
}
