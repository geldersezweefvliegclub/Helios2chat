import { Module } from '@nestjs/common';
import { ErrorMailService } from '../common/error-mail.service';
import { GoogleModule } from '../google/google.module';
import { HeliosModule } from '../helios/helios.module';
import { JournaalWorker } from './journaal.worker';
import { ChatKoppelingService } from './services/chat-koppeling.service';

// workers die Helios MQTT events (zie MqttService) omzetten naar Google Chat berichten, één worker per tabel
@Module({
  imports: [GoogleModule, HeliosModule],
  providers: [JournaalWorker, ErrorMailService, ChatKoppelingService],
})
export class Mqtt2ChatModule {}
