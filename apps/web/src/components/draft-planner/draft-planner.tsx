import { EventAPI, useGetMyEventsQuery } from '@/api/event';
import {
  useCreateEventDraftMutation,
  useDeleteEventDraftMutation,
  useEventDraftsQuery,
  usePublishEventDraftsMutation,
  useUpdateEventDraftMutation,
} from '@/api/event-draft';
import { useGetMeQuery } from '@/api/user';
import { CalendarContext } from '@/components/calendar/contexts/calendar-context';
import { CalendarContextType } from '@/components/calendar/types/calendar-context';
import { undoable } from '@/components/calendar/utils/undo';
import { ConfirmAction } from '@/components/confirm-action/confirm-action';
import {
  CreateEventDialog,
  DialogEventType,
} from '@/components/create-event-dialog';
import { MissingTargetsList } from '@/components/missing-targets/missing-targets-list';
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
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { isAxiosError } from 'axios';
import { addWeeks, endOfDay, isToday, startOfWeek } from 'date-fns';
import {
  Activity,
  Award,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  FileText,
  Plus,
  Send,
  StickyNote,
} from 'lucide-react';
import { ReactNode, useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  EVENT_TYPE,
  Event,
  EventDraft,
  EventDraftContent,
  PublishEventDraftsResult,
} from '@openathlete/shared';

import { DraftCard, DraftGhost, PublishedCard } from './draft-card';
import {
  contentOf,
  dayKey,
  draftWeeks,
  draftsByDay,
  onDay,
} from './draft-content';
import { DraftTemplateDialog } from './draft-template-dialog';

const WEEK = { weekStartsOn: 1 } as const;
const NO_DRAFTS: EventDraft[] = [];
const NO_EVENTS: Event[] = [];

/** The form the coach has open: a new draft, or one to edit */
type Editing = {
  date: Date;
  type: DialogEventType;
  content?: EventDraftContent;
  eventDraftId?: number;
  /** Of the version the form opened on */
  updatedAt?: Date;
};

function DraftDay({
  day,
  onCreate,
  onTemplate,
  children,
}: {
  day: Date;
  onCreate: (type: DialogEventType) => void;
  onTemplate: () => void;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: dayKey(day) });
  const locale = getDateLocale(getLocale());
  return (
    <div
      ref={setNodeRef}
      className={cn(
        'group/day flex min-w-0 flex-col gap-1 border-b p-1.5 md:min-h-32 md:border-r md:last:border-r-0',
        isOver && 'bg-primary/10 ring-2 ring-primary ring-inset',
      )}
      data-draft-day={dayKey(day)}
    >
      <div className="flex items-center justify-between">
        <span
          className={cn(
            'px-1 text-xs text-muted-foreground',
            isToday(day) && 'font-semibold text-primary',
          )}
        >
          {day.toLocaleDateString(locale, {
            weekday: 'short',
            day: 'numeric',
            month: 'numeric',
          })}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-11 text-muted-foreground md:size-6"
              aria-label={m.draft_add_on({
                date: day.toLocaleDateString(locale, {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                }),
              })}
            >
              <Plus className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onCreate(EVENT_TYPE.TRAINING)}>
              <Activity className="size-4" />
              {m.plan_a_training()}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onTemplate}>
              <FileText className="size-4" />
              {m.set_a_template()}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onCreate(EVENT_TYPE.COMPETITION)}>
              <Award className="size-4" />
              {m.plan_a_competition()}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onCreate(EVENT_TYPE.NOTE)}>
              <StickyNote className="size-4" />
              {m.plan_a_note()}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {children}
    </div>
  );
}

function toastPublished({ eventIds, failed }: PublishEventDraftsResult) {
  if (eventIds.length) {
    toast.success(m.draft_published({ count: eventIds.length }));
  }
  if (!failed.length) return;
  toast.error(m.draft_publish_kept({ count: failed.length }), {
    description: (
      <ul className="space-y-1">
        {failed.map(({ eventDraftId, name, athletes }) => (
          <li key={eventDraftId}>
            {name}
            {athletes && <MissingTargetsList athletes={athletes} />}
          </li>
        ))}
      </ul>
    ),
    // Long enough to read what is missing
    duration: 12000,
  });
}

/**
 * Plans an athlete's weeks out of their sight. Apart from the calendar on
 * purpose: everything done here makes or changes a draft, and only Publish
 * reaches the athlete.
 */
export function DraftPlanner({
  athleteId,
  athleteName,
}: {
  athleteId: number;
  athleteName: string;
}) {
  const [monday, setMonday] = useState(() => startOfWeek(new Date(), WEEK));
  const { weeks, from, to } = useMemo(() => {
    const weeks = draftWeeks(monday);
    return {
      weeks,
      from: weeks[0][0],
      to: endOfDay(weeks[weeks.length - 1][6]),
    };
  }, [monday]);

  const {
    data: drafts = NO_DRAFTS,
    isError,
    refetch,
  } = useEventDraftsQuery(athleteId);
  const { data: me } = useGetMeQuery();
  const { data: events = NO_EVENTS } = useGetMyEventsQuery(
    true,
    athleteId,
    from,
    to,
    { calendarSummary: true },
  );
  const byDay = useMemo(() => draftsByDay(drafts), [drafts]);
  const published = useMemo(() => {
    const days = new Map<string, Event[]>();
    for (const event of [...events].sort(
      (a, b) => a.startDate.getTime() - b.startDate.getTime(),
    )) {
      // A done session shows as its activity, as in the calendar
      if ('relatedActivity' in event && event.relatedActivity) continue;
      const key = dayKey(event.startDate);
      days.set(key, [...(days.get(key) ?? []), event]);
    }
    return days;
  }, [events]);

  const createMutation = useCreateEventDraftMutation(athleteId);
  const updateMutation = useUpdateEventDraftMutation(athleteId);
  const deleteMutation = useDeleteEventDraftMutation(athleteId);
  const publishMutation = usePublishEventDraftsMutation(athleteId);

  const [editing, setEditing] = useState<Editing | null>(null);
  const [templateDay, setTemplateDay] = useState<Date | null>(null);
  const [toPublish, setToPublish] = useState<number[] | null>(null);
  const [dragged, setDragged] = useState<EventDraft['content'] | Event | null>(
    null,
  );

  const failed = (error?: unknown) => {
    const status = isAxiosError(error) ? error.response?.status : undefined;
    if (status === 409) toast.error(m.draft_conflict());
    else if (status === 404) toast.error(m.draft_gone());
    else toast.error(m.draft_save_failed());
    return status;
  };
  const create = (content: EventDraftContent) =>
    createMutation.mutateAsync({ athleteId, content });

  const save = async (content: EventDraftContent) => {
    try {
      if (editing?.eventDraftId && editing.updatedAt) {
        await updateMutation.mutateAsync({
          eventDraftId: editing.eventDraftId,
          content,
          updatedAt: editing.updatedAt,
        });
      } else {
        await create(content);
      }
      toast.success(m.draft_saved());
      setEditing(null);
    } catch (error) {
      const status = failed(error);
      if (status !== 404 && status !== 409) return;
      // The form stays open with what was typed. Saved again, it replaces the
      // other coach's version, or is a new draft if theirs is gone
      const { data } = await refetch();
      const latest = data?.find(
        ({ eventDraftId }) => eventDraftId === editing?.eventDraftId,
      );
      setEditing(
        (current) =>
          current && {
            ...current,
            eventDraftId: latest?.eventDraftId,
            updatedAt: latest?.updatedAt,
          },
      );
    }
  };

  const remove = async (draft: EventDraft) => {
    try {
      await deleteMutation.mutateAsync(draft.eventDraftId);
      undoable(m.calendar_items_deleted({ count: 1 }), () =>
        create(draft.content),
      );
    } catch (error) {
      failed(error);
      void refetch();
    }
  };

  const publish = async () => {
    if (!toPublish) return;
    try {
      toastPublished(await publishMutation.mutateAsync(toPublish));
    } catch {
      toast.error(m.draft_publish_failed());
    } finally {
      setToPublish(null);
    }
  };

  const onDragEnd = async ({ active, over }: DragEndEvent) => {
    setDragged(null);
    if (!over) return;
    const day = String(over.id);
    const draft = active.data.current?.draft as EventDraft | undefined;
    const event = active.data.current?.event as Event | undefined;
    try {
      if (draft) {
        if (dayKey(draft.content.startDate) === day) return;
        await updateMutation.mutateAsync({
          eventDraftId: draft.eventDraftId,
          content: onDay(draft.content, day),
          updatedAt: draft.updatedAt,
        });
      } else if (event && dayKey(event.startDate) !== day) {
        // The calendar only has a summary: the workout comes with the event
        const content = contentOf(await EventAPI.getEvent(event.eventId));
        if (!content) return failed();
        await create(onDay(content, day));
      }
    } catch (error) {
      failed(error);
    }
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // A short press: a finger must still be able to scroll the page
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 6 },
    }),
  );
  // The session form only reads whose calendar it is
  const context = useMemo(
    () => ({ athleteId, events: NO_EVENTS }) as unknown as CalendarContextType,
    [athleteId],
  );
  const locale = getDateLocale(getLocale());
  const range = `${from.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} – ${to.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}`;

  return (
    <div className="flex flex-col gap-3 max-md:p-4" data-draft-planner>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-primary/60 bg-primary/5 px-4 py-3">
        <EyeOff className="size-4 shrink-0 text-primary" aria-hidden />
        <p className="min-w-0 flex-1 basis-60 text-sm">
          {m.draft_hint({ athlete: athleteName })}
        </p>
        <Button
          className="max-md:h-11"
          disabled={drafts.length === 0}
          onClick={() =>
            setToPublish(drafts.map(({ eventDraftId }) => eventDraftId))
          }
          data-publish-all
        >
          <Send className="size-4" />
          {m.draft_publish_all({ count: drafts.length })}
        </Button>
      </div>
      {isError && (
        <p className="text-sm text-destructive">{m.draft_load_failed()}</p>
      )}

      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          className="max-md:size-11"
          aria-label={m.calendar_previous_week()}
          onClick={() => setMonday(addWeeks(monday, -1))}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <span className="min-w-40 text-center text-sm font-medium tabular-nums">
          {range}
        </span>
        <Button
          variant="outline"
          size="icon"
          className="max-md:size-11"
          aria-label={m.calendar_next_week()}
          onClick={() => setMonday(addWeeks(monday, 1))}
        >
          <ChevronRight className="size-4" />
        </Button>
        <Button
          variant="outline"
          className="max-md:h-11"
          onClick={() => setMonday(startOfWeek(new Date(), WEEK))}
        >
          {m.nav_tab_today()}
        </Button>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={({ active }) => {
          const { draft, event } = (active.data.current ?? {}) as {
            draft?: EventDraft;
            event?: Event;
          };
          setDragged(draft?.content ?? event ?? null);
        }}
        onDragCancel={() => setDragged(null)}
        onDragEnd={(event) => void onDragEnd(event)}
      >
        {weeks.map((days) => {
          const weekDrafts = days.flatMap(
            (day) => byDay.get(dayKey(day)) ?? [],
          );
          return (
            <section
              key={dayKey(days[0])}
              className="overflow-hidden rounded-xl border bg-card"
              data-draft-week={dayKey(days[0])}
            >
              <div className="flex min-h-10 items-center justify-between gap-2 border-b bg-muted/50 px-3 py-1 text-xs text-muted-foreground">
                <span className="tabular-nums">
                  {days[0].toLocaleDateString(locale, {
                    day: 'numeric',
                    month: 'long',
                  })}{' '}
                  –{' '}
                  {days[6].toLocaleDateString(locale, {
                    day: 'numeric',
                    month: 'long',
                  })}
                </span>
                {weekDrafts.length > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="max-md:h-11"
                    onClick={() =>
                      setToPublish(
                        weekDrafts.map(({ eventDraftId }) => eventDraftId),
                      )
                    }
                    data-publish-week
                  >
                    <Send className="size-3.5" />
                    {m.draft_publish_week({ count: weekDrafts.length })}
                  </Button>
                )}
              </div>
              <div className="grid md:grid-cols-7">
                {days.map((day) => (
                  <DraftDay
                    key={dayKey(day)}
                    day={day}
                    onCreate={(type) => setEditing({ date: day, type })}
                    onTemplate={() => setTemplateDay(day)}
                  >
                    {(published.get(dayKey(day)) ?? []).map((event) => (
                      <PublishedCard key={event.eventId} event={event} />
                    ))}
                    {(byDay.get(dayKey(day)) ?? []).map((draft) => (
                      <DraftCard
                        key={draft.eventDraftId}
                        draft={draft}
                        mine={draft.author.userId === me?.userId}
                        onEdit={() =>
                          setEditing({
                            date: draft.content.startDate,
                            type: draft.content.type,
                            content: draft.content,
                            eventDraftId: draft.eventDraftId,
                            updatedAt: draft.updatedAt,
                          })
                        }
                        onCopy={() => void create(draft.content).catch(failed)}
                        onPublish={() => setToPublish([draft.eventDraftId])}
                        onDelete={() => void remove(draft)}
                      />
                    ))}
                  </DraftDay>
                ))}
              </div>
            </section>
          );
        })}
        <DragOverlay dropAnimation={null}>
          {dragged && <DraftGhost item={dragged} />}
        </DragOverlay>
      </DndContext>

      <CalendarContext.Provider value={context}>
        {editing && (
          <CreateEventDialog
            open
            onClose={() => setEditing(null)}
            date={editing.date}
            type={editing.type}
            prefilledData={editing.content}
            athleteId={athleteId}
            saveDraft={save}
          />
        )}
      </CalendarContext.Provider>
      {templateDay && (
        <DraftTemplateDialog
          onClose={() => setTemplateDay(null)}
          onPick={(content) => {
            setTemplateDay(null);
            setEditing({
              date: templateDay,
              type: content.type,
              content: templateOn(content, templateDay),
            });
          }}
        />
      )}
      <ConfirmAction
        open={toPublish !== null}
        onClose={() => setToPublish(null)}
        onConfirm={() => void publish()}
        title={m.draft_publish_title({ count: toPublish?.length ?? 0 })}
        message={m.draft_publish_message({ athlete: athleteName })}
        confirmText={m.draft_publish()}
        isLoading={publishMutation.isPending}
      />
    </div>
  );
}

/** A template has the time it was saved at: a draft of it starts at 8, as one
 *  dropped on the calendar does */
function templateOn(content: EventDraftContent, day: Date): EventDraftContent {
  const startDate = new Date(day);
  startDate.setHours(8, 0, 0, 0);
  const length = content.endDate.getTime() - content.startDate.getTime();
  return {
    ...content,
    startDate,
    endDate: new Date(startDate.getTime() + Math.max(length, 0)),
  };
}
