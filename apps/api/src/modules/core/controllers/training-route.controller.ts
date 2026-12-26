import { Response } from 'express';
import { ZodValidationPipe } from 'nestjs-zod';

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import {
  type RouteCandidatesQuery,
  type SetTrainingRouteDto,
  routeCandidatesQuerySchema,
  setTrainingRouteDtoSchema,
} from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { TrainingRouteService } from '../services/training-route.service';

@ApiTags('Training route')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@Controller('event/:eventId/route')
export class TrainingRouteController {
  constructor(private readonly routes: TrainingRouteService) {}

  @Get()
  @ApiOperation({ summary: 'The route planned for a training' })
  @ApiResponse({
    status: 200,
    description: '`route`, null when the training has none',
  })
  @ApiResponse({ status: 404, description: 'No such training to read' })
  async get(
    @JwtUser() user: AuthUser,
    @Param('eventId', ParseIntPipe) eventId: number,
  ) {
    return { route: await this.routes.get(user, eventId) };
  }

  @Get('gpx')
  @Throttle(RATE_LIMITS.activityFile)
  @ApiOperation({
    summary: 'Download the route planned for a training as GPX',
    description:
      'The route as a GPX 1.1 track, to import it as a course in Garmin Connect or open it in another app. Points have their altitude when known, and no time. A route taken from a Garmin recording names it as its source (`<src>`). Limited to 30 files a minute.',
  })
  @ApiProduces('application/gpx+xml')
  @ApiResponse({
    status: 200,
    description: 'The GPX file, as an attachment',
    content: {
      'application/gpx+xml': { schema: { type: 'string', format: 'binary' } },
    },
  })
  @ApiResponse({
    status: 404,
    description: 'No such training to read, or it has no route',
  })
  @ApiResponse({ status: 429, description: 'Too many files requested' })
  async getGpx(
    @JwtUser() user: AuthUser,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Res() res: Response,
  ) {
    const file = await this.routes.getGpx(user, eventId);
    res.setHeader('Content-Type', 'application/gpx+xml; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName}"`,
    );
    // Private data: never from a shared cache
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(file.content);
  }

  @Get('candidates')
  @ApiOperation({
    summary: 'Earlier runs a planned run can take its route from',
    description:
      "The athlete's running and trail running activities with a GPS track, newest first, 20 at a time. A coach can ask for those of another athlete they coach, their own, or `all` of them with `athlete`; an athlete only has their own. Distances and elevation gains are in metres. `nextCursor` is the `cursor` of the next page, null on the last one.",
  })
  @ApiResponse({ status: 200, description: 'The runs' })
  @ApiResponse({ status: 400, description: 'Not a run, or a wrong filter' })
  @ApiResponse({
    status: 404,
    description:
      'No such training to change, or no athlete whose runs it can take',
  })
  candidates(
    @JwtUser() user: AuthUser,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Query(new ZodValidationPipe(routeCandidatesQuerySchema))
    query: RouteCandidatesQuery,
  ) {
    return this.routes.candidates(user, eventId, query);
  }

  @Put()
  @ApiOperation({
    summary: 'Plan the route of an earlier run for a training',
    description:
      "Copies the way of one of the athlete's own runs, simplified and without times or heart rate, in place of any route already planned. A coach can also take a run of another athlete they coach, or their own: `name` and `recordedAt` are then null, and the route goes when the account of whoever ran it is deleted. Deleting the run later keeps the route.",
  })
  @ApiResponse({ status: 200, description: '`route`, as planned' })
  @ApiResponse({ status: 400, description: 'Not a run, or no GPS track' })
  @ApiResponse({ status: 404, description: 'No such training or run' })
  async set(
    @JwtUser() user: AuthUser,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Body(new ZodValidationPipe(setTrainingRouteDtoSchema))
    dto: SetTrainingRouteDto,
  ) {
    return { route: await this.routes.set(user, eventId, dto) };
  }

  @Delete()
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove the route planned for a training' })
  @ApiResponse({ status: 204, description: 'Removed, or there was none' })
  @ApiResponse({ status: 404, description: 'No such training to change' })
  async remove(
    @JwtUser() user: AuthUser,
    @Param('eventId', ParseIntPipe) eventId: number,
  ): Promise<void> {
    await this.routes.remove(user, eventId);
  }
}
