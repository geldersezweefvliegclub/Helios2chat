import { Injectable, Logger } from '@nestjs/common';
import { LoginService } from '../helios/apiservice/login.service';
import { ApiService } from '../helios/apiservice/api.service';
import { ErrorMailService } from '../common/error-mail.service';
import { ChatEvent, ChatResponse } from './chat2helios.types';

/**
 * Verwerkt Google Chat events en roept de Helios REST API aan.
 */
@Injectable()
export class Chat2HeliosService {
  private readonly logger = new Logger(Chat2HeliosService.name);

  constructor(
    private readonly loginService: LoginService,
    private readonly apiService: ApiService,
    private readonly errorMailService: ErrorMailService,
  ) {}

  async handleEvent(event: ChatEvent): Promise<ChatResponse> {
    this.logger.verbose(`Chat event: ${event.type} van ${event.user?.email ?? event.user?.name} in ${event.space?.name}`);

    try {
      switch (event.type) {
        case 'ADDED_TO_SPACE':     return this.handleAddedToSpace(event);
        case 'REMOVED_FROM_SPACE': return {};
        case 'MESSAGE':            return await this.handleMessage(event);
        default:
          this.logger.debug(`Geen handler voor Chat event type: ${event.type}`);
          return {};
      }
    } catch (err) {
      this.logger.error(`Verwerken Chat event mislukt: ${err}`);
      await this.errorMailService.sendError(`Chat → Helios: verwerken ${event.type} mislukt`, err);
      return { text: 'Er ging iets mis bij het verwerken van je bericht.' };
    }
  }

  private handleAddedToSpace(event: ChatEvent): ChatResponse {
    this.logger.log(`Toegevoegd aan space ${event.space?.name} (${event.space?.displayName ?? ''})`);
    return {};
  }

  private async handleMessage(event: ChatEvent): Promise<ChatResponse> {
    this.logger.debug(`Bericht: ${event.message?.argumentText ?? event.message?.text}`);

    // TODO: business logica — bericht interpreteren en Helios REST API aanroepen, bv.:
    // await this.loginService.zorgVoorSessie();   // logt alleen in als er nog geen sessie is
    // await this.apiService.post('...', { ... });
    return {};
  }
}
