import { cleanWorkoutSteps } from '@/components/create-event-dialog/utils/workout-helpers';
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';

import {
  EVENT_TYPE,
  Event,
  EventDraft,
  EventDraftContent,
  WorkoutDto,
  eventDraftContentSchema,
} from '@openathlete/shared';

/** The weeks the planner shows at once */
export const DRAFT_WEEKS = 4;

export const dayKey = (date: Date) => format(date, 'yyyy-MM-dd');

export const draftWeeks = (monday: Date): Date[][] =>
  Array.from({ length: DRAFT_WEEKS }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => addDays(monday, week * 7 + day)),
  );

/** The same content on another local day, at the same time */
export function onDay<T extends EventDraftContent>(content: T, day: string): T {
  const offset = differenceInCalendarDays(parseISO(day), content.startDate);
  return {
    ...content,
    startDate: addDays(content.startDate, offset),
    endDate: addDays(content.endDate, offset),
  };
}

/**
 * What a draft keeps of a session of the calendar or of a template. Null for
 * what is not drafted: activities and questionnaires. The schema drops the
 * rest: ids, dates and what the athlete did with the original.
 */
export function contentOf(event: Event): EventDraftContent | null {
  const workout =
    event.type === EVENT_TYPE.TRAINING
      ? (event as { workout?: WorkoutDto }).workout
      : undefined;
  const content = eventDraftContentSchema.safeParse({
    ...event,
    description: 'description' in event ? (event.description ?? '') : '',
    ...(event.type === EVENT_TYPE.TRAINING && {
      objectives: event.objectives ?? [],
      workout: { steps: cleanWorkoutSteps(workout?.steps ?? []) },
    }),
  });
  return content.success ? content.data : null;
}

/** Drafts by local day; the API sends them in order */
export function draftsByDay(drafts: EventDraft[]): Map<string, EventDraft[]> {
  const days = new Map<string, EventDraft[]>();
  for (const draft of [...drafts].sort(
    (a, b) => a.content.startDate.getTime() - b.content.startDate.getTime(),
  )) {
    const key = dayKey(draft.content.startDate);
    days.set(key, [...(days.get(key) ?? []), draft]);
  }
  return days;
}
