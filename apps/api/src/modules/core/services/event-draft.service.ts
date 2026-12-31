import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import type { Prisma } from '@openathlete/database';
import {
  EventDraft,
  EventDraftContent,
  PublishEventDraftsDto,
  PublishEventDraftsResult,
  SaveEventDraftDto,
  UpdateEventDraftDto,
  eventDraftContentSchema,
} from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { MissingAthleteTargetsException } from '../helpers/athlete-targets';
import { EventService } from './event.service';

const DRAFT_SELECT = {
  eventDraftId: true,
  athleteId: true,
  content: true,
  updatedAt: true,
} satisfies Prisma.EventDraftSelect;

/** Past this, a publication that never ended (a restart) can be tried again */
const PUBLISHING_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Sessions a coach prepares out of the athlete's sight. Only their author
 * reaches them, and only while they coach the athlete. Publishing goes through
 * EventService.createEvent like any new session, so targets, load, watch
 * export and permissions are the same; before that nothing leaves this table.
 */
@Injectable()
export class EventDraftService {
  private readonly logger = new Logger(EventDraftService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly eventService: EventService,
  ) {}

  private assertCoaches(user: AuthUser, athleteId: number) {
    const coached = (user.coachAthletes ?? []).some(
      (link) => link.athleteId === athleteId,
    );
    if (!coached) {
      throw new ForbiddenException('Only a coach of the athlete drafts plans');
    }
  }

  /** Every draft for the athlete, the first day first */
  async list(user: AuthUser, athleteId: number): Promise<EventDraft[]> {
    this.assertCoaches(user, athleteId);
    const drafts = await this.prisma.eventDraft.findMany({
      where: { coachUserId: user.userId, athleteId },
      select: DRAFT_SELECT,
      orderBy: [{ startDate: 'asc' }, { eventDraftId: 'asc' }],
    });
    return drafts.map(toDraft);
  }

  async create(user: AuthUser, dto: SaveEventDraftDto): Promise<EventDraft> {
    this.assertCoaches(user, dto.athleteId);
    const draft = await this.prisma.eventDraft.create({
      data: {
        coachUserId: user.userId,
        athleteId: dto.athleteId,
        startDate: dto.content.startDate,
        content: toJson(dto.content),
      },
      select: DRAFT_SELECT,
    });
    return toDraft(draft);
  }

  async update(
    user: AuthUser,
    eventDraftId: number,
    dto: UpdateEventDraftDto,
  ): Promise<EventDraft> {
    await this.findOwn(user, eventDraftId);
    const draft = await this.prisma.eventDraft.update({
      where: { eventDraftId },
      data: {
        startDate: dto.content.startDate,
        content: toJson(dto.content),
      },
      select: DRAFT_SELECT,
    });
    return toDraft(draft);
  }

  async delete(user: AuthUser, eventDraftId: number): Promise<void> {
    await this.findOwn(user, eventDraftId);
    await this.prisma.eventDraft.delete({ where: { eventDraftId } });
  }

  /**
   * Puts drafts in the athlete's calendar. One that cannot be created stays a
   * draft and is reported; the others are published.
   */
  async publish(
    user: AuthUser,
    dto: PublishEventDraftsDto,
  ): Promise<PublishEventDraftsResult> {
    this.assertCoaches(user, dto.athleteId);
    const drafts = await this.prisma.eventDraft.findMany({
      where: {
        eventDraftId: { in: dto.eventDraftIds },
        coachUserId: user.userId,
        athleteId: dto.athleteId,
      },
      select: DRAFT_SELECT,
      orderBy: { startDate: 'asc' },
    });

    const result: PublishEventDraftsResult = { eventIds: [], failed: [] };
    // One at a time: each creation computes the load of its week
    for (const row of drafts) {
      const { eventDraftId } = row;
      if (!(await this.claim(eventDraftId))) continue;
      const { content } = toDraft(row);
      let eventId: number;
      try {
        const event = await this.eventService.createEvent(user, {
          ...content,
          athleteId: dto.athleteId,
        });
        eventId = event.eventId;
      } catch (error) {
        await this.prisma.eventDraft.update({
          where: { eventDraftId },
          data: { publishingAt: null },
        });
        const missing =
          error instanceof MissingAthleteTargetsException
            ? error.athletes
            : null;
        if (!missing) {
          this.logger.warn(`Draft ${eventDraftId} not published: ${error}`);
        }
        result.failed.push({
          eventDraftId,
          name: content.name,
          reason: missing ? 'MISSING_TARGETS' : 'OTHER',
          ...(missing && { athletes: missing }),
        });
        continue;
      }
      await this.prisma.eventDraft.delete({ where: { eventDraftId } });
      result.eventIds.push(eventId);
    }
    return result;
  }

  /** False when another request is publishing it, or has just done so */
  private async claim(eventDraftId: number): Promise<boolean> {
    const { count } = await this.prisma.eventDraft.updateMany({
      where: {
        eventDraftId,
        OR: [
          { publishingAt: null },
          {
            publishingAt: { lt: new Date(Date.now() - PUBLISHING_TIMEOUT_MS) },
          },
        ],
      },
      data: { publishingAt: new Date() },
    });
    return count === 1;
  }

  /** Someone else's draft, or one for an athlete no longer coached, is missing */
  private async findOwn(user: AuthUser, eventDraftId: number) {
    const draft = await this.prisma.eventDraft.findFirst({
      where: {
        eventDraftId,
        coachUserId: user.userId,
        athleteId: {
          in: (user.coachAthletes ?? []).map((link) => link.athleteId),
        },
      },
      select: { eventDraftId: true },
    });
    if (!draft) throw new NotFoundException('Draft not found');
    return draft;
  }
}

/** Dates as ISO strings: what a JSON column holds */
const toJson = (content: EventDraftContent): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(content)) as Prisma.InputJsonValue;

const toDraft = (
  row: Prisma.EventDraftGetPayload<{ select: typeof DRAFT_SELECT }>,
): EventDraft => ({
  ...row,
  content: eventDraftContentSchema.parse(row.content),
});
