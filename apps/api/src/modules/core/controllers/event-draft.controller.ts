import { ZodValidationPipe } from 'nestjs-zod';

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import {
  EventDraft,
  PublishEventDraftsDto,
  PublishEventDraftsResult,
  SaveEventDraftDto,
  UpdateEventDraftDto,
  publishEventDraftsDtoSchema,
  saveEventDraftDtoSchema,
  updateEventDraftDtoSchema,
} from '@openathlete/shared';

import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { EventDraftService } from '../services/event-draft.service';

@ApiTags('Event drafts')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@Controller('event-drafts')
export class EventDraftController {
  constructor(private readonly eventDraftService: EventDraftService) {}

  @Get()
  @ApiOperation({
    summary: 'List the drafts for an athlete',
    description:
      'Sessions the coaches of the athlete share, whoever drafted them. The athlete never sees them until published. The earliest first.',
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiResponse({ status: 200, description: 'The drafts' })
  @ApiResponse({
    status: 403,
    description: 'The user does not coach this athlete',
  })
  list(
    @JwtUser() user: AuthUser,
    @Query('athleteId', ParseIntPipe) athleteId: number,
  ): Promise<EventDraft[]> {
    return this.eventDraftService.list(user, athleteId);
  }

  @Post()
  @ApiOperation({
    summary: 'Draft a session, a race or a note for an athlete',
    description:
      'Takes the content POST /event takes. Nothing reaches the athlete, their watch or their notifications.',
  })
  @ApiResponse({ status: 201, description: 'The draft' })
  @ApiResponse({ status: 400, description: 'Invalid content' })
  @ApiResponse({
    status: 403,
    description: 'The user does not coach this athlete',
  })
  create(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(saveEventDraftDtoSchema))
    dto: SaveEventDraftDto,
  ): Promise<EventDraft> {
    return this.eventDraftService.create(user, dto);
  }

  @Post('publish')
  @HttpCode(200)
  @ApiOperation({
    summary: "Publish drafts to the athlete's calendar",
    description:
      'Each draft becomes a session, created as by POST /event. One that cannot be created stays a draft and is listed in failed.',
  })
  @ApiResponse({ status: 200, description: '{ eventIds, failed }' })
  @ApiResponse({
    status: 403,
    description: 'The user does not coach this athlete',
  })
  publish(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(publishEventDraftsDtoSchema))
    dto: PublishEventDraftsDto,
  ): Promise<PublishEventDraftsResult> {
    return this.eventDraftService.publish(user, dto);
  }

  @Put(':eventDraftId')
  @ApiOperation({
    summary: "Replace a draft's content, its day included",
    description:
      'With the updatedAt of the edited version, refused when another coach has changed the draft since.',
  })
  @ApiParam({ name: 'eventDraftId', type: Number })
  @ApiResponse({ status: 200, description: 'The draft' })
  @ApiResponse({ status: 400, description: 'Invalid content' })
  @ApiResponse({
    status: 404,
    description: 'No such draft for an athlete the user coaches',
  })
  @ApiResponse({
    status: 409,
    description: 'Changed by another coach, or being published',
  })
  update(
    @JwtUser() user: AuthUser,
    @Param('eventDraftId', ParseIntPipe) eventDraftId: number,
    @Body(new ZodValidationPipe(updateEventDraftDtoSchema))
    dto: UpdateEventDraftDto,
  ): Promise<EventDraft> {
    return this.eventDraftService.update(user, eventDraftId, dto);
  }

  @Delete(':eventDraftId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a draft' })
  @ApiParam({ name: 'eventDraftId', type: Number })
  @ApiResponse({ status: 204, description: 'Deleted' })
  @ApiResponse({
    status: 404,
    description: 'No such draft for an athlete the user coaches',
  })
  @ApiResponse({
    status: 409,
    description: 'Changed by another coach, or being published',
  })
  delete(
    @JwtUser() user: AuthUser,
    @Param('eventDraftId', ParseIntPipe) eventDraftId: number,
  ): Promise<void> {
    return this.eventDraftService.delete(user, eventDraftId);
  }
}
