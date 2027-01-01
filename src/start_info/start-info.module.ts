import { Module } from '@nestjs/common';
import { ErrorMailService } from '../common/error-mail.service';
import { GoogleModule } from '../google/google.module';
import { HeliosModule } from '../helios/helios.module';
import { StartInfoBuilder } from './start-info.builder';
import { StartInfoWorker } from './start-info.worker';

// direct bericht aan de vlieger en inzittende na de landing, met de vlucht zoals die geregistreerd is
@Module({
  imports: [GoogleModule, HeliosModule],
  providers: [StartInfoWorker, StartInfoBuilder, ErrorMailService],
})
export class StartInfoModule {}
