import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ChatAuthGuard } from './chat-auth.guard';
import { Chat2HeliosService } from './chat2helios.service';
import { ChatEvent, ChatResponse } from './chat2helios.types';

/**
 * HTTP endpoint voor de Google Chat app (Chat API → App configuration → HTTP endpoint URL).
 */
@Controller('chat')
@UseGuards(ChatAuthGuard)
export class Chat2HeliosController {
  constructor(private readonly chat2HeliosService: Chat2HeliosService) {}

  @Post('events')
  @HttpCode(200)
  async events(@Body() event: ChatEvent): Promise<ChatResponse> {
    return this.chat2HeliosService.handleEvent(event);
  }
}
