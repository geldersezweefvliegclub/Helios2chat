import { Module } from '@nestjs/common';
import { ChatKoppelingService } from './chat-koppeling.service';
import { GoogleService } from './google.service';

@Module({
  providers: [GoogleService, ChatKoppelingService],
  exports: [GoogleService, ChatKoppelingService],
})
export class GoogleModule {}
