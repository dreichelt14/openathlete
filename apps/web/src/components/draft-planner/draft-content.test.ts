import { describe, expect, it } from 'vitest';

import {
  EVENT_TYPE,
  Event,
  EventDraft,
  EventDraftContent,
  SPORT_TYPE,
} from '@openathlete/shared';

import { contentOf, draftWeeks, draftsByDay, onDay } from './draft-content';

const note = (startDate: Date): EventDraftContent => ({
  type: EVENT_TYPE.NOTE,
  name: 'Camp',
  description: 'Bring skis',
  startDate,
  endDate: new Date(startDate.getTime() + 3_600_000),
});

describe('onDay', () => {
  it('keeps the time of day across the change to winter time', () => {
    const moved = onDay(note(new Date(2026, 9, 24, 18, 30)), '2026-10-26');
    expect(moved.startDate).toEqual(new Date(2026, 9, 26, 18, 30));
    expect(moved.endDate).toEqual(new Date(2026, 9, 26, 19, 30));
  });
});

describe('contentOf', () => {
  it('keeps the plan of a session, not what was done with it', () => {
    const content = contentOf({
      eventId: 7,
      athleteId: 1,
      type: EVENT_TYPE.TRAINING,
      name: 'Threshold',
      description: null,
      sport: SPORT_TYPE.RUNNING,
      objectives: null,
      goalDuration: 3600,
      doneAt: new Date(),
      relatedActivityId: 9,
      startDate: new Date(2026, 9, 24, 18),
      endDate: new Date(2026, 9, 24, 19),
    } as unknown as Event);
    expect(content).toMatchObject({
      name: 'Threshold',
      goalDuration: 3600,
      workout: { steps: [] },
    });
    expect(content).not.toHaveProperty('eventId');
    expect(content).not.toHaveProperty('doneAt');
    expect(content).not.toHaveProperty('relatedActivityId');
  });

  it('does not draft activities', () => {
    expect(
      contentOf({
        eventId: 7,
        type: EVENT_TYPE.ACTIVITY,
        name: 'Run',
        startDate: new Date(),
        endDate: new Date(),
      } as unknown as Event),
    ).toBeNull();
  });
});

describe('draftsByDay', () => {
  it('groups by local day, in the order of the day', () => {
    const draft = (eventDraftId: number, startDate: Date): EventDraft => ({
      eventDraftId,
      athleteId: 1,
      author: { userId: 1, firstName: 'Ann', lastName: 'Lee' },
      content: note(startDate),
      updatedAt: new Date(),
    });
    const days = draftsByDay([
      draft(1, new Date(2026, 9, 24, 18)),
      draft(2, new Date(2026, 9, 24, 7)),
      draft(3, new Date(2026, 9, 25, 0, 30)),
    ]);
    expect(days.get('2026-10-24')?.map((d) => d.eventDraftId)).toEqual([2, 1]);
    expect(days.get('2026-10-25')?.map((d) => d.eventDraftId)).toEqual([3]);
  });
});

describe('draftWeeks', () => {
  it('shows four full weeks', () => {
    const weeks = draftWeeks(new Date(2026, 9, 19));
    expect(weeks.map((week) => week.length)).toEqual([7, 7, 7, 7]);
    expect(weeks[3][6]).toEqual(new Date(2026, 10, 15));
  });
});
