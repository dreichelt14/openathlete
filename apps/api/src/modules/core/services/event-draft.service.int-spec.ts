import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

import {
  EVENT_TYPE,
  EventDraftContent,
  SPORT_TYPE,
  trainingEventSchema,
} from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { accountFixtureSql } from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { MissingAthleteTargetsException } from '../helpers/athlete-targets';
import { EventDraftService } from './event-draft.service';
import { EventService } from './event.service';

// It pulls in every provider; the tests below only need what it returns
jest.mock('./event.service', () => ({ EventService: class {} }));

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

// The fixture: user 1002 coaches athlete 2001 (user 1001), and user 1001
// coaches athlete 2002 back. Each has one draft for the other: 9101 and 9102.
const coach: AuthUser = {
  userId: 1002,
  email: 'coach@example.com',
  athlete: { athleteId: 2002 },
  coachAthletes: [{ athleteId: 2001 }],
};
const athlete: AuthUser = {
  userId: 1001,
  email: 'athlete@example.com',
  athlete: { athleteId: 2001 },
  coachAthletes: [],
};
const ATHLETE_ID = 2001;

const session = (name: string, day: number): EventDraftContent =>
  trainingEventSchema.parse({
    type: EVENT_TYPE.TRAINING,
    name,
    description: '',
    sport: SPORT_TYPE.RUNNING,
    goalDuration: 3600,
    startDate: new Date(Date.UTC(2026, 5, day, 16)),
    endDate: new Date(Date.UTC(2026, 5, day, 17)),
    workout: { steps: [] },
  });

describe('EventDraftService (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: EventDraftService;
  const createEvent = jest.fn();

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new EventDraftService(prisma, {
      createEvent,
    } as unknown as EventService);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    let eventId = 500;
    createEvent.mockReset().mockImplementation(async () => ({
      eventId: ++eventId,
    }));
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) await prisma.$executeRawUnsafe(sql);
    await prisma.eventDraft.deleteMany({ where: { coachUserId: 1002 } });
  });

  const names = async () =>
    (await service.list(coach, ATHLETE_ID)).map(({ content }) => content.name);
  const draft = (name: string, day: number) =>
    service.create(coach, {
      athleteId: ATHLETE_ID,
      content: session(name, day),
    });

  it('keeps the content, and lists the first day first', async () => {
    await draft('Long run', 7);
    const { content } = await draft('Intervals', 2);

    expect(content).toEqual(session('Intervals', 2));
    expect(await names()).toEqual(['Intervals', 'Long run']);
    expect(createEvent).not.toHaveBeenCalled();
  });

  it('never shows a draft to the athlete', async () => {
    const { eventDraftId } = await draft('Intervals', 2);

    await expect(service.list(athlete, ATHLETE_ID)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      service.publish(athlete, {
        athleteId: ATHLETE_ID,
        eventDraftIds: [eventDraftId],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.delete(athlete, eventDraftId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  describe('with several coaches', () => {
    const colleague: AuthUser = { ...coach, userId: 1003 };
    beforeEach(async () => {
      await prisma.$executeRawUnsafe(
        `INSERT INTO "user" (user_id, email, password, first_name, last_name, updated_at) VALUES (1003, 'colleague@example.com', 'x', 'Col', 'League', now())`,
      );
    });

    it('shares the drafts, with who wrote each', async () => {
      await draft('Intervals', 2);
      await service.create(colleague, {
        athleteId: ATHLETE_ID,
        content: session('Long run', 7),
      });

      for (const user of [coach, colleague]) {
        const drafts = await service.list(user, ATHLETE_ID);
        expect(
          drafts.map(({ content, author }) => [content.name, author.userId]),
        ).toEqual([
          ['Intervals', 1002],
          ['Long run', 1003],
        ]);
      }
    });

    it('lets each change, delete and publish the drafts of the other', async () => {
      const first = await draft('Intervals', 2);
      const second = await draft('Long run', 7);

      const moved = await service.update(colleague, first.eventDraftId, {
        content: session('Hills', 3),
      });
      // It stays the draft of who wrote it
      expect(moved.author.userId).toBe(1002);
      expect(moved.content.name).toBe('Hills');

      await service.delete(colleague, second.eventDraftId);
      await service.publish(colleague, {
        athleteId: ATHLETE_ID,
        eventDraftIds: [first.eventDraftId],
      });
      expect(createEvent).toHaveBeenCalledWith(
        colleague,
        expect.objectContaining({ name: 'Hills' }),
      );
      expect(await names()).toEqual([]);
    });

    it('refuses to overwrite what the other saved meanwhile', async () => {
      const { eventDraftId, updatedAt } = await draft('Intervals', 2);
      const save = (user: AuthUser, name: string) =>
        service.update(user, eventDraftId, {
          content: session(name, 2),
          updatedAt,
        });
      const results = await Promise.allSettled([
        save(coach, 'Mine'),
        save(colleague, 'Theirs'),
      ]);

      const refused = results.filter((result) => result.status === 'rejected');
      expect(refused).toHaveLength(1);
      expect(refused[0].reason).toBeInstanceOf(ConflictException);
    });

    it('says a draft is gone once the other has published it', async () => {
      const { eventDraftId } = await draft('Intervals', 2);
      await service.publish(colleague, {
        athleteId: ATHLETE_ID,
        eventDraftIds: [eventDraftId],
      });
      await expect(
        service.update(coach, eventDraftId, { content: session('Late', 2) }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  it('leaves a draft unchanged when it cannot be published', async () => {
    const { eventDraftId, updatedAt } = await draft('Intervals', 2);
    createEvent.mockRejectedValueOnce(new Error('down'));
    await service.publish(coach, {
      athleteId: ATHLETE_ID,
      eventDraftIds: [eventDraftId],
    });
    expect((await service.get(coach, eventDraftId)).updatedAt).toEqual(
      updatedAt,
    );
  });

  it('closes the drafts to a coach the athlete has left', async () => {
    const { eventDraftId } = await draft('Intervals', 2);
    const former: AuthUser = { ...coach, coachAthletes: [] };

    await expect(service.list(former, ATHLETE_ID)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.delete(former, eventDraftId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('moves a draft to another day', async () => {
    const { eventDraftId } = await draft('Intervals', 9);
    await draft('Long run', 7);
    await service.update(coach, eventDraftId, {
      content: session('Intervals', 2),
    });

    expect(await names()).toEqual(['Intervals', 'Long run']);
  });

  it('publishes the chosen drafts and keeps the others', async () => {
    const intervals = await draft('Intervals', 2);
    await draft('Long run', 7);

    expect(
      await service.publish(coach, {
        athleteId: ATHLETE_ID,
        eventDraftIds: [intervals.eventDraftId],
      }),
    ).toEqual({ eventIds: [501], failed: [] });
    expect(createEvent).toHaveBeenCalledWith(coach, {
      ...session('Intervals', 2),
      athleteId: ATHLETE_ID,
    });
    expect(await names()).toEqual(['Long run']);
  });

  it('keeps a draft the athlete lacks the targets of, and publishes the rest', async () => {
    const intervals = await draft('Intervals', 2);
    const long = await draft('Long run', 7);
    const athletes = [
      {
        athleteId: ATHLETE_ID,
        firstName: 'Ana',
        lastName: 'Test',
        missing: [],
      },
    ];
    createEvent.mockRejectedValueOnce(
      new MissingAthleteTargetsException(athletes),
    );
    const publish = () =>
      service.publish(coach, {
        athleteId: ATHLETE_ID,
        eventDraftIds: [intervals.eventDraftId, long.eventDraftId],
      });

    expect(await publish()).toEqual({
      eventIds: [501],
      failed: [
        {
          eventDraftId: intervals.eventDraftId,
          name: 'Intervals',
          reason: 'MISSING_TARGETS',
          athletes,
        },
      ],
    });
    expect(await names()).toEqual(['Intervals']);
    // Free to be published once the zone exists
    expect((await publish()).eventIds).toEqual([502]);
  });

  it('creates one session when published twice at once', async () => {
    const { eventDraftId } = await draft('Intervals', 2);
    const publish = () =>
      service.publish(coach, {
        athleteId: ATHLETE_ID,
        eventDraftIds: [eventDraftId],
      });
    const results = await Promise.all([publish(), publish()]);

    expect(createEvent).toHaveBeenCalledTimes(1);
    expect(results.flatMap(({ eventIds }) => eventIds)).toEqual([501]);
  });
});
