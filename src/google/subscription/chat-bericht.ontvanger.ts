import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { chat_v1, pubsub_v1 } from 'googleapis';
import { setTimeout as wacht } from 'node:timers/promises';
import { ErrorMailService } from '../../common/error-mail.service';
import { GoogleService } from '../google.service';
import { CHAT_BERICHT, ChatBerichtEvent } from './chat-bericht.events';

const WACHT_NA_FOUT = 30_000;
const MAX_BERICHTEN = 10;

/** Data van message.v1.created, of van batchCreated als er veel berichten tegelijk zijn. */
interface BerichtData {
  message?: { name?: string };
  messages?: { message?: { name?: string } }[];
}

/**
 * Haalt de meldingen van Google Chat op bij Pub/Sub (GOOGLE_PUBSUB_SUBSCRIPTION), leest het bericht via de Chat API
 * en verstuurt het binnen de applicatie als CHAT_BERICHT. Berichten van Chat apps, ook die van onszelf, tellen niet mee.
 */
@Injectable()
export class ChatBerichtOntvanger implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ChatBerichtOntvanger.name);
  private readonly stop = new AbortController();
  private pubsub?: pubsub_v1.Pubsub;
  private chat?: chat_v1.Chat;
  private storing = false;   // er is al een mail verstuurd over de huidige storing

  constructor(
    private readonly configService: ConfigService,
    private readonly googleService: GoogleService,
    private readonly eventEmitter: EventEmitter2,
    private readonly errorMailService: ErrorMailService,
  ) {}

  onApplicationBootstrap(): void {
    const subscription = this.configService.get<string>('GOOGLE_PUBSUB_SUBSCRIPTION');
    if (!subscription) {
      this.logger.warn('GOOGLE_PUBSUB_SUBSCRIPTION niet gezet, berichten uit Google Chat worden niet ontvangen');
      return;
    }
    void this.luister(subscription);
  }

  onApplicationShutdown(): void {
    this.stop.abort();
  }

  private async luister(subscription: string): Promise<void> {
    const { signal } = this.stop;
    this.logger.log(`Luistert naar Google Chat berichten via ${subscription}`);

    while (!signal.aborted) {
      try {
        await this.haalBerichtenOp(subscription);
        if (this.storing) this.logger.log('Ontvangen van Google Chat berichten werkt weer');
        this.storing = false;
      } catch (err) {
        if (signal.aborted) return;
        this.logger.error(`Ontvangen van Google Chat berichten mislukt: ${err}`);
        if (!this.storing) {
          this.storing = true;
          await this.errorMailService.sendError('Ontvangen van Google Chat berichten mislukt', err);
        }
        await wacht(WACHT_NA_FOUT, undefined, { signal }).catch(() => undefined);
      }
    }
  }

  /**
   * Eén ronde: wacht tot er meldingen zijn (Google houdt het request open) en verwerk ze. Een melding wordt pas
   * bevestigd als hij verwerkt is; gaat er iets mis, dan levert Pub/Sub hem opnieuw af.
   */
  async haalBerichtenOp(subscription: string): Promise<void> {
    this.pubsub ??= this.googleService.getPubsubApi();
    const { subscriptions } = this.pubsub.projects;

    const antwoord = await subscriptions.pull(
      { subscription, requestBody: { maxMessages: MAX_BERICHTEN } },
      { signal: this.stop.signal },
    );

    let fout: unknown;
    for (const { ackId, message } of antwoord.data.receivedMessages ?? []) {
      try {
        await this.verwerk(message ?? {});
      } catch (err) {
        fout ??= err;   // de andere meldingen gaan gewoon door
        continue;
      }
      await subscriptions.acknowledge({ subscription, requestBody: { ackIds: [ackId as string] } });
    }
    if (fout) throw fout;
  }

  private async verwerk(melding: pubsub_v1.Schema$PubsubMessage): Promise<void> {
    const type = melding.attributes?.['ce-type'] ?? '';

    if (type.startsWith('google.workspace.events.subscription.')) {
      // verlopen of gestopt abonnement: ChatAbonnementService herstelt dat binnen een uur
      this.logger.log(`Melding over een abonnement: ${type}`);
      return;
    }
    if (!/^google\.workspace\.chat\.message\.v1\.(created|batchCreated)$/.test(type)) {
      this.logger.debug(`Geen handler voor melding: ${type}`);
      return;
    }

    let data: BerichtData;
    try {
      data = JSON.parse(Buffer.from(melding.data ?? '', 'base64').toString('utf8')) as BerichtData;
    } catch {
      this.logger.error(`Ongeldige JSON in melding ${melding.messageId}`);   // opnieuw afleveren helpt niet
      return;
    }

    const namen = [data.message?.name, ...(data.messages ?? []).map((m) => m.message?.name)];
    for (const naam of namen) {
      if (naam) await this.verwerkBericht(naam);
    }
  }

  private async verwerkBericht(naam: string): Promise<void> {
    this.chat ??= this.googleService.getChatLeesApi();

    let bericht: chat_v1.Schema$Message;
    try {
      bericht = (await this.chat.spaces.messages.get({ name: naam })).data;
    } catch (err) {
      const fout = err as { code?: number | string; status?: number };
      if (Number(fout.code) === 404 || fout.status === 404) {
        this.logger.warn(`Bericht ${naam} bestaat niet meer`);
        return;
      }
      throw err;
    }

    if (bericht.sender?.type === 'BOT') return;

    // een doorgestuurd bericht (FORWARD) heeft ook een citaat, maar is geen reactie
    const metadata = bericht.quotedMessageMetadata;
    const citaat = metadata?.quoteType !== 'FORWARD' ? metadata?.name ?? undefined : undefined;
    const isReactie = bericht.threadReply === true || citaat !== undefined;
    const thread = bericht.thread?.name ?? undefined;
    const space = naam.split('/').slice(0, 2).join('/');

    this.logger.verbose(
      `Chat bericht ontvangen: ${naam} van ${bericht.sender?.name}, reactie: ${isReactie}, thread: ${thread}, citaat: ${citaat}`,
    );
    await this.eventEmitter.emitAsync(CHAT_BERICHT, new ChatBerichtEvent(space, thread, isReactie, citaat, bericht));
  }
}
