import { ForbiddenException, NotFoundException } from '@nestjs/common';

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

  it('never shows a draft to another coach of the athlete', async () => {
    const { eventDraftId } = await draft('Intervals', 2);
    const other: AuthUser = { ...coach, userId: 1001 };

    expect(await service.list(other, ATHLETE_ID)).toEqual([]);
    await expect(
      service.update(other, eventDraftId, { content: session('Mine', 3) }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(
      await service.publish(other, {
        athleteId: ATHLETE_ID,
        eventDraftIds: [eventDraftId],
      }),
    ).toEqual({ eventIds: [], failed: [] });
    expect(createEvent).not.toHaveBeenCalled();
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
