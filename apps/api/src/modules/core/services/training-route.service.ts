import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '@openathlete/database';
import {
  RouteCandidatesDto,
  RouteCandidatesQuery,
  RoutePoint,
  SPORT_TYPE,
  SetTrainingRouteDto,
  TrainingRouteDto,
  isRouteSport,
} from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { accessibleBy } from 'src/modules/auth/services/casl-prisma';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { activityToGpx, gpxFileName } from '../helpers/activity-gpx';
import { RouteRunService } from './route-run.service';

const ROUTE_SELECT = {
  name: true,
  distance: true,
  elevationGain: true,
  points: true,
  source: true,
  recordedAt: true,
} satisfies Prisma.TrainingRouteSelect;

type StoredRoute = Prisma.TrainingRouteGetPayload<{
  select: typeof ROUTE_SELECT;
}>;

const toDto = (route: StoredRoute, editable: boolean): TrainingRouteDto => ({
  ...route,
  editable,
  points: route.points as RoutePoint[],
});

/** The route of a planned run */
@Injectable()
export class TrainingRouteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    private readonly runs: RouteRunService,
  ) {}

  async get(user: AuthUser, eventId: number): Promise<TrainingRouteDto | null> {
    const ability = await this.abilities.getFor({ user });
    const event = await this.prisma.event.findFirst({
      where: {
        AND: [
          { eventId, type: 'TRAINING' },
          accessibleBy(ability, 'read').Event,
        ],
      },
      select: {
        athleteId: true,
        training: { select: { route: { select: ROUTE_SELECT } } },
      },
    });
    if (!event) throw new NotFoundException('Training not found');
    const route = event.training?.route;
    return route
      ? toDto(route, await this.isOwn(user, event.athleteId, route))
      : null;
  }

  /**
   * Whether the user may keep a copy: the way an athlete ran does not get into
   * their coach's library, where it could be planned for everyone else.
   */
  private async isOwn(
    { userId, athlete }: AuthUser,
    athleteId: number | null,
    { points }: Pick<StoredRoute, 'points'>,
  ): Promise<boolean> {
    if (athlete && athlete.athleteId === athleteId) return true;
    const kept = await this.prisma.coachRoute.findFirst({
      where: { userId, points: { equals: points as Prisma.InputJsonValue } },
      select: { coachRouteId: true },
    });
    return kept !== null;
  }

  /**
   * The route as a GPX file, to follow it on a watch or in another app. It has
   * no point times: it is a way to run, not a recording.
   */
  async getGpx(user: AuthUser, eventId: number) {
    const route = await this.get(user, eventId);
    const file = route && {
      name: route.name,
      // A kept route has no day of its own: that of the file
      startDate: route.recordedAt ?? new Date(),
    };
    const content =
      file &&
      activityToGpx(
        { ...file, sport: SPORT_TYPE.RUNNING, source: route.source },
        {
          latlng: route.points.map(([lat, lon]) => [lat, lon]),
          // Not a number: the point is written without an altitude
          altitude: route.points.map(([, , altitude]) => altitude ?? NaN),
        },
      );
    if (!content) throw new NotFoundException('No route for this training');
    return { content, fileName: gpxFileName(file) };
  }

  /**
   * The runs with a GPS track of the athlete the session is planned for,
   * newest first.
   */
  async candidates(
    user: AuthUser,
    eventId: number,
    query: RouteCandidatesQuery,
  ): Promise<RouteCandidatesDto> {
    const { athleteId } = await this.editableRun(user, eventId);
    return this.runs.list(user, athleteId, query);
  }

  /**
   * Copies a way into the session, over any other: that of one of the
   * athlete's own runs, whoever plans, or one of the planner's own routes.
   */
  async set(
    user: AuthUser,
    eventId: number,
    dto: SetTrainingRouteDto,
  ): Promise<TrainingRouteDto> {
    const { athleteId, eventTrainingId } = await this.editableRun(
      user,
      eventId,
    );
    const data =
      'coachRouteId' in dto
        ? await this.coachRoute(user, dto.coachRouteId)
        : await this.runs.route(user, athleteId, dto.activityEventId);
    const route = await this.prisma.trainingRoute.upsert({
      where: { eventTrainingId },
      create: { ...data, eventTrainingId },
      update: data,
      select: ROUTE_SELECT,
    });
    return toDto(route, await this.isOwn(user, athleteId, route));
  }

  /** One of the routes the user keeps, never someone else's */
  private async coachRoute(user: AuthUser, coachRouteId: number) {
    const route = await this.prisma.coachRoute.findFirst({
      where: { coachRouteId, userId: user.userId },
      select: {
        name: true,
        distance: true,
        elevationGain: true,
        points: true,
        source: true,
      },
    });
    if (!route) throw new NotFoundException('Route not found');
    return {
      ...route,
      points: route.points as Prisma.InputJsonValue,
      recordedAt: null,
    };
  }

  async remove(user: AuthUser, eventId: number): Promise<void> {
    const { eventTrainingId } = await this.editable(user, eventId);
    await this.prisma.trainingRoute.deleteMany({ where: { eventTrainingId } });
  }

  /** The planned session, when the user may change it */
  private async editable(user: AuthUser, eventId: number) {
    const ability = await this.abilities.getFor({ user });
    const event = await this.prisma.event.findFirst({
      where: {
        AND: [
          { eventId, type: 'TRAINING' },
          accessibleBy(ability, 'update').Event,
        ],
      },
      select: {
        athleteId: true,
        training: { select: { eventTrainingId: true, sport: true } },
      },
    });
    // A template has no athlete, so no runs to choose from
    if (!event?.training || !event.athleteId) {
      throw new NotFoundException('Training not found');
    }
    return { athleteId: event.athleteId, ...event.training };
  }

  private async editableRun(user: AuthUser, eventId: number) {
    const training = await this.editable(user, eventId);
    if (!isRouteSport(training.sport)) {
      throw new BadRequestException('A route needs a run');
    }
    return training;
  }
}
