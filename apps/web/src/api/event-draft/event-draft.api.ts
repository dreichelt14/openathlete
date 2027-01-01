import client, { routes } from '@/utils/axios';

import {
  EventDraft,
  EventDraftContent,
  PublishEventDraftsDto,
  PublishEventDraftsResult,
  SaveEventDraftDto,
  eventDraftSchema,
  publishEventDraftsResultSchema,
} from '@openathlete/shared';

export class EventDraftAPI {
  static async list(athleteId: number): Promise<EventDraft[]> {
    const res = await client.get(routes.eventDraft.list, {
      params: { athleteId },
    });
    return eventDraftSchema.array().parse(res.data);
  }

  static async create(body: SaveEventDraftDto): Promise<EventDraft> {
    const res = await client.post(routes.eventDraft.list, body);
    return eventDraftSchema.parse(res.data);
  }

  static async update({
    eventDraftId,
    content,
    updatedAt,
  }: {
    eventDraftId: number;
    content: EventDraftContent;
    /** Of the version that was edited: another coach's change is not lost */
    updatedAt: Date;
  }): Promise<EventDraft> {
    const res = await client.put(routes.eventDraft.one(eventDraftId), {
      content,
      updatedAt,
    });
    return eventDraftSchema.parse(res.data);
  }

  static async delete(eventDraftId: number): Promise<void> {
    await client.delete(routes.eventDraft.one(eventDraftId));
  }

  static async publish(
    body: PublishEventDraftsDto,
  ): Promise<PublishEventDraftsResult> {
    const res = await client.post(routes.eventDraft.publish, body);
    return publishEventDraftsResultSchema.parse(res.data);
  }
}
