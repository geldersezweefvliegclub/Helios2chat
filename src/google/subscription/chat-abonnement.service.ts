import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { ErrorMailService } from '../../common/error-mail.service';
import { GoogleService } from '../google.service';
import { ChatKoppelingService } from '../chat-koppeling.service';

export const BERICHT_GEMAAKT = 'google.workspace.chat.message.v1.created';

/**
 * Abonneert de Chat app op nieuwe berichten in alle spaces uit chat-koppelingen.json (Google Workspace Events API).
 * Google zet die berichten op het Pub/Sub topic GOOGLE_PUBSUB_TOPIC, zie ChatBerichtOntvanger.
 * Een abonnement zonder inhoud van het bericht is 7 dagen geldig; het wordt ieder uur verlengd, of opnieuw gemaakt.
 */
@Injectable()
export class ChatAbonnementService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ChatAbonnementService.name);
  private readonly mislukt = new Set<string>();   // spaces met een storing, daarvoor is al een mail verstuurd

  constructor(
    private readonly configService: ConfigService,
    private readonly googleService: GoogleService,
    private readonly koppelingService: ChatKoppelingService,
    private readonly errorMailService: ErrorMailService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.activeerSubscription();
  }

  // zorgt dat de app geabonneerd blijft op berichten in alle spaces uit chat-koppelingen.json
  @Cron('0 5 * * * *', { name: 'chat-abonnementen' })
  async activeerSubscription(): Promise<void> {
    const topic = this.configService.get<string>('GOOGLE_PUBSUB_TOPIC');
    if (!topic) return;

    for (const space of this.koppelingService.spaces()) {
      try {
        await this.activeerSpaceSubscription(space, topic);
        this.mislukt.delete(space);
      } catch (err) {
        this.logger.error(`Abonneren op berichten in ${space} mislukt: ${err}`);
        if (!this.mislukt.has(space)) {
          this.mislukt.add(space);
          await this.errorMailService.sendError(`Abonneren op Chat berichten in ${space} mislukt`, err);
        }
      }
    }
  }

  // activeer het abonnement op berichten in één space, of verleng het
  private async activeerSpaceSubscription(space: string, topic: string): Promise<void> {
    const { subscriptions } = this.googleService.getWorkspaceEventsApi();
    const targetResource = `//chat.googleapis.com/${space}`;

    const lijst = await subscriptions.list({
      filter: `event_types:"${BERICHT_GEMAAKT}" AND target_resource="${targetResource}"`,
    });
    const bestaand = lijst.data.subscriptions?.[0];

    if (!bestaand?.name) {
      const { data } = await subscriptions.create({
        requestBody: {
          targetResource,
          eventTypes: [BERICHT_GEMAAKT],
          notificationEndpoint: { pubsubTopic: topic },
          payloadOptions: { includeResource: false },
        },
      });
      if (data.error) throw new Error(data.error.message ?? 'onbekende fout');
      this.logger.log(`Geabonneerd op berichten in ${space}`);
      return;
    }

    // Google staat per space één abonnement van onze app toe en het topic ligt vast. Niet zelf verwijderen: het kan
    // van een andere installatie zijn
    const anderTopic = bestaand.notificationEndpoint?.pubsubTopic;
    if (anderTopic !== topic) {
      throw new Error(`Er is al een abonnement (${bestaand.name}) op een ander topic: ${anderTopic}`);
    }

    if (bestaand.state === 'SUSPENDED') {
      this.logger.warn(`Abonnement op ${space} was gestopt (${bestaand.suspensionReason}), wordt opnieuw gestart`);
      const { data } = await subscriptions.reactivate({ name: bestaand.name, requestBody: {} });
      if (data.error) throw new Error(data.error.message ?? 'onbekende fout');
    }

    // ttl 0 = de maximale geldigheid
    const { data } = await subscriptions.patch({ name: bestaand.name, updateMask: 'ttl', requestBody: { ttl: '0s' } });
    if (data.error) throw new Error(data.error.message ?? 'onbekende fout');
    this.logger.verbose(`Abonnement op berichten in ${space} verlengd`);
  }
}
