import { CompetitionPriorityBadge } from '@/components/calendar/competition-priority-badge';
import { formatCompactDuration } from '@/components/calendar/utils/week-summary';
import { SportIcon } from '@/components/sport-icon/sport-icon';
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
import { useDraggable } from '@dnd-kit/core';
import { Copy, MoreVertical, Pencil, Send, Trash2 } from 'lucide-react';

import { EVENT_TYPE, Event, EventDraft } from '@openathlete/shared';

function CardContent({ item }: { item: EventDraft['content'] | Event }) {
  const duration =
    'goalDuration' in item && item.goalDuration
      ? item.goalDuration
      : 'movingTime' in item
        ? item.movingTime
        : undefined;
  return (
    <>
      <span className="flex w-full min-w-0 items-center gap-1.5">
        {'sport' in item && item.sport && (
          <SportIcon sport={item.sport} decorative className="shrink-0" />
        )}
        {'priority' in item && (
          <CompetitionPriorityBadge priority={item.priority} />
        )}
        <span className="truncate font-medium">{item.name}</span>
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">
        {item.startDate.toLocaleTimeString(getDateLocale(getLocale()), {
          hour: '2-digit',
          minute: '2-digit',
        })}
        {!!duration && ` · ${formatCompactDuration(duration)}`}
      </span>
    </>
  );
}

const CARD =
  'flex w-full min-w-0 flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left text-sm select-none';
const DRAFT =
  'border border-dashed border-primary/60 bg-primary/5 dark:bg-primary/15';

/** A session the athlete does not see yet */
export function DraftCard({
  draft,
  mine,
  onEdit,
  onCopy,
  onPublish,
  onDelete,
}: {
  draft: EventDraft;
  /** Not one another coach of the athlete wrote */
  mine: boolean;
  onEdit: () => void;
  onCopy: () => void;
  onPublish: () => void;
  onDelete: () => void;
}) {
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: `draft-${draft.eventDraftId}`,
    data: { draft },
  });
  return (
    <div
      className={cn('relative rounded-md', DRAFT, isDragging && 'opacity-40')}
      data-draft={draft.eventDraftId}
    >
      <button
        type="button"
        ref={setNodeRef}
        {...listeners}
        onClick={onEdit}
        className={cn(CARD, 'cursor-grab max-md:pr-12')}
      >
        <span className="text-[0.6875rem] font-semibold tracking-wide text-primary uppercase">
          {m.draft_label()}
        </span>
        <CardContent item={draft.content} />
        {!mine && (
          <span
            className="w-full truncate text-xs text-muted-foreground"
            data-draft-author
          >
            {m.draft_by({
              name: `${draft.author.firstName} ${draft.author.lastName}`,
            })}
          </span>
        )}
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="absolute top-0 right-0 size-11 md:size-7"
            aria-label={m.draft_actions({ name: draft.content.name })}
          >
            <MoreVertical className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onPublish}>
            <Send className="size-4" />
            {m.draft_publish()}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onEdit}>
            <Pencil className="size-4" />
            {m.edit()}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onCopy}>
            <Copy className="size-4" />
            {m.draft_duplicate()}
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={onDelete}>
            <Trash2 className="size-4" />
            {m.delete_()}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** What the athlete already sees: dragged, it is copied into a draft */
export function PublishedCard({ event }: { event: Event }) {
  const plan =
    event.type !== EVENT_TYPE.ACTIVITY &&
    event.type !== EVENT_TYPE.QUESTIONNAIRE;
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: `event-${event.eventId}`,
    data: { event },
    disabled: !plan,
  });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      className={cn(
        CARD,
        'border bg-muted/40',
        plan && 'cursor-grab',
        isDragging && 'opacity-40',
      )}
      data-published={event.eventId}
    >
      <CardContent item={event} />
    </div>
  );
}

/** The card under the pointer: whatever is dragged lands as a draft */
export function DraftGhost({ item }: { item: EventDraft['content'] | Event }) {
  return (
    <div className="rounded-md bg-card shadow-lg ring-2 ring-primary">
      <div className={cn(CARD, DRAFT, 'cursor-grabbing')}>
        <CardContent item={item} />
      </div>
    </div>
  );
}
