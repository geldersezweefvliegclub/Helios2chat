import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ErrorMailService } from '../common/error-mail.service';
import { HerinneringDienstenWorkflowService } from './herinnering-diensten-workflow.service';

// standaard iedere avond om 20:00, de avond voor de dienst
const CRON_EXPRESSION = process.env.CRON_HERINNERING_DIENSTEN || '0 20 * * *';

@Injectable()
export class HerinneringDienstenScheduler {
  private readonly logger = new Logger(HerinneringDienstenScheduler.name);

  constructor(
    private readonly workflow: HerinneringDienstenWorkflowService,
    private readonly errorMailService: ErrorMailService,
  ) {
    this.logger.log(`Cron expressie: ${CRON_EXPRESSION}`);
  }

  @Cron(CRON_EXPRESSION, { name: 'herinnering-diensten', timeZone: process.env.CRON_TIMEZONE || 'Europe/Amsterdam' })
  async handleCron(): Promise<void> {
    try {
      await this.workflow.run();
    } catch (err) {
      this.logger.error(`Herinnering diensten mislukt: ${err}`);
      await this.errorMailService.sendError('Herinnering diensten mislukt', err);
    }
  }
}
