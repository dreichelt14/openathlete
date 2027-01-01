import { EventAPI, usePlanForAthletesMutation } from '@/api/event';
import { useShiftActions } from '@/components/calendar/hooks/use-shift-actions';
import { undoable } from '@/components/calendar/utils/undo';
import { toastMissingTargets } from '@/components/missing-targets/toast-missing-targets';
import { m } from '@/paraglide/messages';
import { DragEndEvent } from '@dnd-kit/core';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Cycle, EVENT_TYPE, Event } from '@openathlete/shared';

import { BoardCell, dropOf, unavailableOn } from './board';

/**
 * Moves or copies the dropped session, with an Undo in the toast. On a day the
 * athlete cannot train it warns but does not refuse: it may be deliberate.
 */
export function useBoardDrop(
  athletes: { athleteId: number; name: string }[],
  cyclesOf: (athleteId: number) => Cycle[],
) {
  const queryClient = useQueryClient();
  const { move } = useShiftActions();
  const planMutation = usePlanForAthletesMutation();

  return async ({ active, over }: DragEndEvent) => {
    const event = active.data.current?.event as Event | undefined;
    const cell = over?.data.current?.cell as BoardCell | undefined;
    const drop = event && cell && dropOf(event, cell);
    if (!drop) return;

    const athlete =
      athletes.find(({ athleteId }) => athleteId === cell.athleteId)?.name ??
      '';
    // A note is not a session: it may well be about the trip or the injury
    const periods =
      event.type === EVENT_TYPE.NOTE
        ? []
        : unavailableOn(cyclesOf(cell.athleteId), cell.day);
    const warning = periods.length
      ? m.side_by_side_unavailable({
          athlete,
          period: periods.map(({ name }) => name).join(', '),
        })
      : undefined;

    if (drop.kind === 'move') {
      await move([event.eventId], drop.offsetDays, warning);
      return;
    }
    try {
      const { batchId } = await planMutation.mutateAsync({
        source: { kind: 'events', eventIds: [event.eventId] },
        athleteIds: [drop.athleteId],
        date: drop.date,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      undoable(
        m.side_by_side_copied({ session: event.name, athlete }),
        async () => {
          await EventAPI.undoBatch(batchId);
          await queryClient.invalidateQueries();
        },
        warning,
      );
    } catch (error) {
      if (!toastMissingTargets(error))
        toast.error(m.plan_for_athletes_failed());
    }
  };
}
