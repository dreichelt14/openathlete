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
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import {
  type RouteCandidatesQuery,
  type SetTrainingRouteDto,
  routeCandidatesQuerySchema,
  setTrainingRouteDtoSchema,
} from '@openathlete/shared';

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

  @Get('candidates')
  @ApiOperation({
    summary: 'Earlier runs a planned run can take its route from',
    description:
      "The athlete's running and trail running activities with a GPS track, newest first, 20 at a time. Distances and elevation gains are in metres. `nextCursor` is the `cursor` of the next page, null on the last one.",
  })
  @ApiResponse({ status: 200, description: 'The runs' })
  @ApiResponse({ status: 400, description: 'Not a run, or a wrong filter' })
  @ApiResponse({ status: 404, description: 'No such training to change' })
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
      "Copies the way of one of the athlete's own runs, simplified and without times or heart rate, in place of any route already planned. Deleting the run later keeps the route.",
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
