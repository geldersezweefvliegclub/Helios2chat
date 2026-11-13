import { Module } from '@nestjs/common';
import { Chat2HeliosController } from './chat2helios.controller';
import { Chat2HeliosService } from './chat2helios.service';
import { ChatAuthGuard } from './chat-auth.guard';
import { ErrorMailService } from '../common/error-mail.service';
import { GoogleModule } from '../google/google.module';
import { HeliosModule } from '../helios/helios.module';

@Module({
  imports: [GoogleModule, HeliosModule],
  controllers: [Chat2HeliosController],
  providers: [Chat2HeliosService, ChatAuthGuard, ErrorMailService],
})
export class Chat2HeliosModule {}
