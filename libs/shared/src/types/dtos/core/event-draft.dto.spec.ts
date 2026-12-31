import { describe, expect, it } from 'vitest';

import { EVENT_TYPE } from '../../misc';
import {
  EVENT_DRAFTS_PUBLISH_MAX,
  eventDraftContentSchema,
  publishEventDraftsDtoSchema,
} from './event-draft.dto';

const dates = {
  startDate: '2026-06-01T08:00:00.000Z',
  endDate: '2026-06-01T09:00:00.000Z',
};

describe('eventDraftContentSchema', () => {
  it('reads the dates a JSON column holds back as dates', () => {
    const content = eventDraftContentSchema.parse({
      type: EVENT_TYPE.NOTE,
      name: 'Camp',
      description: 'Bring skis',
      ...dates,
    });
    expect(content.startDate).toEqual(new Date(dates.startDate));
  });

  it('drafts plans only: an activity is done, not planned', () => {
    expect(
      eventDraftContentSchema.safeParse({
        type: EVENT_TYPE.ACTIVITY,
        name: 'Run',
        description: 'Bring skis',
        ...dates,
      }).success,
    ).toBe(false);
  });
});

describe('publishEventDraftsDtoSchema', () => {
  it('takes at least one draft, and no more than a season of them', () => {
    const publish = (count: number) =>
      publishEventDraftsDtoSchema.safeParse({
        athleteId: 1,
        eventDraftIds: Array.from({ length: count }, (_, i) => i + 1),
      }).success;
    expect(publish(0)).toBe(false);
    expect(publish(1)).toBe(true);
    expect(publish(EVENT_DRAFTS_PUBLISH_MAX + 1)).toBe(false);
  });
});
