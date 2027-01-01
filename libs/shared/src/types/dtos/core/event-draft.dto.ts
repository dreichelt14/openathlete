import { z } from 'zod';

import {
  competitionEventSchema,
  noteEventSchema,
  trainingEventSchema,
} from './create-event.dto';
import { athleteMissingTargetsSchema } from './missing-targets.dto';

/** What the "publish all" button sends at once: about a season of sessions */
export const EVENT_DRAFTS_PUBLISH_MAX = 200;

/**
 * What the coaches can prepare out of the athlete's sight: the same content as
 * the session it becomes. Activities are done, not planned; questionnaires
 * are placed from their own library.
 */
export const eventDraftContentSchema = z.discriminatedUnion('type', [
  trainingEventSchema,
  competitionEventSchema,
  noteEventSchema,
]);
export type EventDraftContent = z.infer<typeof eventDraftContentSchema>;

export const saveEventDraftDtoSchema = z.object({
  /** Whose calendar the draft is for; it cannot change later */
  athleteId: z.number().int().positive(),
  content: eventDraftContentSchema,
});
export type SaveEventDraftDto = z.infer<typeof saveEventDraftDtoSchema>;

export const updateEventDraftDtoSchema = z.object({
  content: eventDraftContentSchema,
  /**
   * The updatedAt of the version that was edited: refused (409) when another
   * coach has changed the draft since. Omitted, the last one to save wins.
   */
  updatedAt: z.coerce.date().optional(),
});
export type UpdateEventDraftDto = z.infer<typeof updateEventDraftDtoSchema>;

export const eventDraftSchema = z.object({
  eventDraftId: z.number(),
  athleteId: z.number(),
  content: eventDraftContentSchema,
  /** Who drafted it: the coaches of an athlete share their drafts */
  author: z.object({
    userId: z.number(),
    firstName: z.string(),
    lastName: z.string(),
  }),
  updatedAt: z.coerce.date(),
});
export type EventDraft = z.infer<typeof eventDraftSchema>;

export const publishEventDraftsDtoSchema = z.object({
  athleteId: z.number().int().positive(),
  eventDraftIds: z
    .array(z.number().int().positive())
    .min(1)
    .max(EVENT_DRAFTS_PUBLISH_MAX),
});
export type PublishEventDraftsDto = z.infer<typeof publishEventDraftsDtoSchema>;

export const publishEventDraftsResultSchema = z.object({
  /** The sessions now in the athlete's calendar */
  eventIds: z.array(z.number()),
  /** Drafts that stay drafts, with what kept them from being published */
  failed: z.array(
    z.object({
      eventDraftId: z.number(),
      name: z.string(),
      reason: z.enum(['MISSING_TARGETS', 'OTHER']),
      /** For MISSING_TARGETS: what the athlete lacks */
      athletes: z.array(athleteMissingTargetsSchema).optional(),
    }),
  ),
});
export type PublishEventDraftsResult = z.infer<
  typeof publishEventDraftsResultSchema
>;
