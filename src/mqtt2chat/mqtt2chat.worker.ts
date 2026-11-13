import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { GoogleService } from '../google/google.service';
import { ErrorMailService } from '../common/error-mail.service';
import { MQTT_HELIOS, HeliosMqttEvent } from '../mqtt/mqtt.events';

/**
 * Luistert naar Helios MQTT events en plaatst berichten in Google Chat.
 */
@Injectable()
export class Mqtt2ChatWorker {
  private readonly logger = new Logger(Mqtt2ChatWorker.name);

  constructor(
    private readonly googleService: GoogleService,
    private readonly errorMailService: ErrorMailService,
  ) {}

  @OnEvent(MQTT_HELIOS, { async: true })
  async handleHeliosEvent(event: HeliosMqttEvent): Promise<void> {
    this.logger.debug(`Helios event ontvangen: ${event.type} op ${event.table} (id: ${event.recordId})`);

    try {
      // TODO: business logica — bepaal of/welk bericht naar welke space gaat
      // await this.googleService.sendChatMessage({ text: '...' });
    } catch (err) {
      this.logger.error(`Verwerken MQTT event mislukt: ${err}`);
      await this.errorMailService.sendError(`MQTT → Chat: verwerken ${event.table} mislukt`, err);
    }
  }
}
