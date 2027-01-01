import { Module } from '@nestjs/common';
import { ErrorMailService } from '../common/error-mail.service';
import { GoogleModule } from '../google/google.module';
import { HeliosModule } from '../helios/helios.module';
import { HerinneringDienstenBuilder } from './herinnering-diensten.builder';
import { HerinneringDienstenScheduler } from './herinnering-diensten.scheduler';
import { HerinneringDienstenWorkflowService } from './herinnering-diensten-workflow.service';

// herinnering aan leden met een dienst op de volgende dag, als direct bericht in Google Chat
@Module({
  imports: [GoogleModule, HeliosModule],
  providers: [HerinneringDienstenScheduler, HerinneringDienstenWorkflowService, HerinneringDienstenBuilder, ErrorMailService],
})
export class HerinneringDienstenModule {}
