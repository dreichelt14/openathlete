import { DialogEventType } from '@/components/create-event-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getDateLocale } from '@/utils/locales';
import { cn } from '@/utils/shadcn';
import { useDroppable } from '@dnd-kit/core';
import { Activity, Award, FileText, Plus, StickyNote } from 'lucide-react';

import { EVENT_TYPE, Event } from '@openathlete/shared';

import { BoardCell, dayKey } from './board';
import { BoardAction } from './board-dialogs';
import { BoardSession } from './board-session';

/** One day of one athlete */
export function BoardDay({
  athlete,
  day,
  events,
  onAction,
}: {
  athlete: { athleteId: number; name: string };
  day: Date;
  events: Event[];
  onAction: (action: BoardAction) => void;
}) {
  const { athleteId } = athlete;
  const cell: BoardCell = { athleteId, day: dayKey(day) };
  const { setNodeRef, isOver } = useDroppable({
    id: `${athleteId}/${cell.day}`,
    data: { cell },
  });
  const create = (type: DialogEventType) => () =>
    onAction({ kind: 'create', athleteId, date: day, type });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'group/cell flex min-w-0 flex-col gap-1 border-l p-1.5',
        isOver && 'bg-primary/10 ring-2 ring-primary ring-inset',
      )}
      data-board-cell={`${athleteId}/${cell.day}`}
    >
      {events.map((event) => (
        <BoardSession
          key={event.eventId}
          event={event}
          onOpen={() =>
            onAction({ kind: 'open', athleteId, eventId: event.eventId })
          }
        />
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="h-11 w-full text-muted-foreground md:h-7 md:opacity-0 md:group-hover/cell:opacity-100 md:focus-visible:opacity-100 md:data-[state=open]:opacity-100"
            aria-label={m.side_by_side_add({
              athlete: athlete.name,
              date: day.toLocaleDateString(getDateLocale(getLocale()), {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              }),
            })}
          >
            <Plus className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={create(EVENT_TYPE.TRAINING)}>
            <Activity className="size-4" />
            {m.plan_a_training()}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() =>
              onAction({ kind: 'template', athleteId, date: day })
            }
          >
            <FileText className="size-4" />
            {m.set_a_template()}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={create(EVENT_TYPE.COMPETITION)}>
            <Award className="size-4" />
            {m.plan_a_competition()}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={create(EVENT_TYPE.NOTE)}>
            <StickyNote className="size-4" />
            {m.plan_a_note()}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
