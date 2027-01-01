import {
  ConflictException,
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
  coach: { select: { userId: true, firstName: true, lastName: true } },
  updatedAt: true,
} satisfies Prisma.EventDraftSelect;

/** Past this, a publication that never ended (a restart) can be tried again */
const PUBLISHING_TIMEOUT_MS = 5 * 60 * 1000;

/** Not being published right now */
const free = (): Prisma.EventDraftWhereInput => ({
  OR: [
    { publishingAt: null },
    { publishingAt: { lt: new Date(Date.now() - PUBLISHING_TIMEOUT_MS) } },
  ],
});

/**
 * Sessions the coaches of an athlete prepare together, out of the athlete's
 * sight. Every one of them reads, changes and publishes every draft, whoever
 * wrote it, and only while they coach the athlete. Publishing goes through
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
      where: { athleteId },
      select: DRAFT_SELECT,
      orderBy: [{ startDate: 'asc' }, { eventDraftId: 'asc' }],
    });
    return drafts.map(toDraft);
  }

  /** One draft of an athlete the user coaches */
  async get(user: AuthUser, eventDraftId: number): Promise<EventDraft> {
    const draft = await this.prisma.eventDraft.findFirst({
      where: { eventDraftId, ...this.reachedBy(user) },
      select: DRAFT_SELECT,
    });
    if (!draft) throw new NotFoundException('Draft not found');
    return toDraft(draft);
  }

  async create(user: AuthUser, dto: SaveEventDraftDto): Promise<EventDraft> {
    const [draft] = await this.createMany(user, dto.athleteId, [dto.content]);
    return draft;
  }

  /** All of them or none */
  async createMany(
    user: AuthUser,
    athleteId: number,
    contents: EventDraftContent[],
  ): Promise<EventDraft[]> {
    this.assertCoaches(user, athleteId);
    const drafts = await this.prisma.$transaction(
      contents.map((content) =>
        this.prisma.eventDraft.create({
          data: {
            coachUserId: user.userId,
            athleteId,
            startDate: content.startDate,
            content: toJson(content),
          },
          select: DRAFT_SELECT,
        }),
      ),
    );
    return drafts.map(toDraft);
  }

  async update(
    user: AuthUser,
    eventDraftId: number,
    dto: UpdateEventDraftDto,
  ): Promise<EventDraft> {
    await this.assertReaches(user, eventDraftId);
    // In one statement: of two coaches saving the same version, one is told
    const { count } = await this.prisma.eventDraft.updateMany({
      where: {
        eventDraftId,
        ...(dto.updatedAt && { updatedAt: dto.updatedAt }),
        ...free(),
      },
      data: {
        startDate: dto.content.startDate,
        content: toJson(dto.content),
      },
    });
    if (!count) throw await this.changedMeanwhile(eventDraftId);
    return this.get(user, eventDraftId);
  }

  async delete(user: AuthUser, eventDraftId: number): Promise<void> {
    await this.assertReaches(user, eventDraftId);
    const { count } = await this.prisma.eventDraft.deleteMany({
      where: { eventDraftId, ...free() },
    });
    if (!count) throw await this.changedMeanwhile(eventDraftId);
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
        athleteId: dto.athleteId,
      },
      select: { eventDraftId: true },
      orderBy: { startDate: 'asc' },
    });

    const result: PublishEventDraftsResult = { eventIds: [], failed: [] };
    // One at a time: each creation computes the load of its week
    for (const { eventDraftId } of drafts) {
      const row = await this.claim(eventDraftId);
      if (!row) continue;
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
          // Unchanged for a coach who has it open
          data: { publishingAt: null, updatedAt: row.updatedAt },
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

  /** The draft, or null when another request publishes it or has just done so */
  private async claim(eventDraftId: number) {
    for (;;) {
      const draft = await this.prisma.eventDraft.findFirst({
        where: { eventDraftId, ...free() },
        select: DRAFT_SELECT,
      });
      if (!draft) return null;
      // Claims the version just read, and leaves updatedAt as it is: a draft
      // that cannot be published has not changed for who is editing it
      const { updatedAt } = draft;
      const { count } = await this.prisma.eventDraft.updateMany({
        where: { eventDraftId, updatedAt, ...free() },
        data: { publishingAt: new Date(), updatedAt },
      });
      if (count) return draft;
      // Saved or claimed by another in between: read it again
    }
  }

  private reachedBy(user: AuthUser): Prisma.EventDraftWhereInput {
    return {
      athleteId: {
        in: (user.coachAthletes ?? []).map((link) => link.athleteId),
      },
    };
  }

  /** The draft of an athlete the user does not coach is missing to them */
  private async assertReaches(user: AuthUser, eventDraftId: number) {
    const count = await this.prisma.eventDraft.count({
      where: { eventDraftId, ...this.reachedBy(user) },
    });
    if (!count) throw new NotFoundException('Draft not found');
  }

  /** Why a write found nothing: gone, or changed or being published */
  private async changedMeanwhile(eventDraftId: number) {
    const count = await this.prisma.eventDraft.count({
      where: { eventDraftId },
    });
    return count
      ? new ConflictException('Another coach has changed this draft meanwhile')
      : new NotFoundException('Draft not found');
  }
}

/** Dates as ISO strings: what a JSON column holds */
const toJson = (content: EventDraftContent): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(content)) as Prisma.InputJsonValue;

const toDraft = (
  row: Prisma.EventDraftGetPayload<{ select: typeof DRAFT_SELECT }>,
): EventDraft => ({
  eventDraftId: row.eventDraftId,
  athleteId: row.athleteId,
  author: row.coach,
  updatedAt: row.updatedAt,
  content: eventDraftContentSchema.parse(row.content),
});
