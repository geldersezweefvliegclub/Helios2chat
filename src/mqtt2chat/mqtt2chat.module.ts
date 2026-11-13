import { Module } from '@nestjs/common';
import { Mqtt2ChatWorker } from './mqtt2chat.worker';
import { ErrorMailService } from '../common/error-mail.service';
import { GoogleModule } from '../google/google.module';
import { HeliosModule } from '../helios/helios.module';

@Module({
  imports: [GoogleModule, HeliosModule],
  providers: [Mqtt2ChatWorker, ErrorMailService],
})
export class Mqtt2ChatModule {}
