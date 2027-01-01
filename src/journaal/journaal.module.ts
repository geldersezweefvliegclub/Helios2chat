import { Module } from '@nestjs/common';
import { ErrorMailService } from '../common/error-mail.service';
import { GoogleModule } from '../google/google.module';
import { HeliosModule } from '../helios/helios.module';
import { JournaalWorker } from './journaal.worker';
import { ChatKoppelingService } from './chat-koppeling.service';

// bericht in Google Chat als een journaal in Helios wijzigt (event van MqttService)
@Module({
  imports: [GoogleModule, HeliosModule],
  providers: [JournaalWorker, ErrorMailService, ChatKoppelingService],
})
export class JournaalModule {}
