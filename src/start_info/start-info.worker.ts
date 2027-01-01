import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { ChatLid, chatAdres } from '../common/chat-adres';
import { toYmd } from '../common/date.util';
import { ErrorMailService } from '../common/error-mail.service';
import { AANPASSEN } from '../common/helios-const';
import { GoogleService } from '../google/google.service';
import { ApiService } from '../helios/apiservice/api.service';
import { LoginService } from '../helios/apiservice/login.service';
import { HeliosMqttEvent, MQTT_STARTLIJST } from '../mqtt/mqtt.events';
import { StartInfoBuilder } from './start-info.builder';
import { StartRecord } from './start-info.types';

interface GetObjectsResponse<T> {
  dataset?: T[];
}

interface LidRecord extends ChatLid {
  ID?: number;
  NAAM?: string;
}

interface VliegtuigRecord {
  ID: number;
  REG_CALL?: string;
}

/**
 * Luistert naar aangepaste starts (oper_startlijst, event MQTT_STARTLIJST). Is de landingstijd zojuist ingevuld van een
 * start van vandaag op ons vliegveld, dan krijgen de vlieger en de inzittende na START_INFO_VERTRAGING_MINUTEN een direct
 * bericht in Google Chat met de gegevens van de vlucht.
 */
@Injectable()
export class StartInfoWorker implements OnApplicationShutdown {
  private readonly logger = new Logger(StartInfoWorker.name);
  // geplande berichten, per GUID van de start. Alleen in het geheugen: een herstart laat ze vervallen
  private readonly gepland = new Map<string, NodeJS.Timeout>();
  // REG_CALL per vliegtuig ID, voor de log: in het MQTT bericht staat alleen het ID
  private regCalls = new Map<number, string>();

  constructor(
    private readonly loginService: LoginService,
    private readonly apiService: ApiService,
    private readonly googleService: GoogleService,
    private readonly builder: StartInfoBuilder,
    private readonly errorMailService: ErrorMailService,
    private readonly configService: ConfigService,
  ) {}

  @OnEvent(MQTT_STARTLIJST)
  onStartGewijzigd(event: HeliosMqttEvent): void {
    const start = event.resultaat as unknown as StartRecord | null;   // null als de start verwijderd is
    const guid = (event.resultaat ?? event.voor)?.GUID as string | undefined;

    // staat er al een bericht klaar en is de landing gewist (of de start verwijderd, of op een andere dag of een ander
    // veld gezet), dan het bericht uit de wachtlijst halen. Bij iedere andere aanpassing blijft dat ene bericht staan
    if (guid && this.gepland.has(guid) && !(start && this.komtInAanmerking(start))) {
      clearTimeout(this.gepland.get(guid));
      this.gepland.delete(guid);
      void this.logStart((event.resultaat ?? event.voor) as unknown as StartRecord,
        'is gewijzigd of verwijderd, bericht uit de wachtlijst gehaald');
      return;
    }

    if (event.type !== AANPASSEN || !event.voor || !start) {
      return;
    }
    // de landingstijd moet met deze aanpassing voor het eerst ingevuld zijn
    if (event.voor.LANDINGSTIJD || !start.GUID || !this.komtInAanmerking(start)) {
      return;
    }

    // nooit meer dan één wachtend bericht per start
    clearTimeout(this.gepland.get(start.GUID));
    const minuten = this.configService.get<number>('START_INFO_VERTRAGING_MINUTEN', 2);
    this.gepland.set(start.GUID, setTimeout(() => {
      this.gepland.delete(start.GUID);
      void this.verwerk(start);
    }, minuten * 60_000));
    void this.logStart(start, `geland, bericht over ${minuten} minuten`);
  }

  onApplicationShutdown(): void {
    if (this.gepland.size) {
      this.logger.warn(`${this.gepland.size} geplande berichten over een start vervallen door het afsluiten`);
    }
    this.gepland.forEach((timer) => clearTimeout(timer));
    this.gepland.clear();
  }

  // vandaag, geland en op ons vliegveld
  private komtInAanmerking(start: StartRecord): boolean {
    return !!start.LANDINGSTIJD
      && start.DATUM?.slice(0, 10) === toYmd(new Date())
      && start.VELD_ID === this.configService.get<number>('START_INFO_VLIEGVELD_ID', 901);
  }

  private async logStart(start: StartRecord, melding: string): Promise<void> {
    this.logger.log(`Start ${await this.aanduiding(start)} ${melding}`);
  }

  /** Aanduiding van een start voor de log: ID en REG_CALL. Is REG_CALL niet op te halen, dan alleen het ID. */
  private async aanduiding(start: StartRecord): Promise<string> {
    const vliegtuigId = start.VLIEGTUIG_ID;
    if (vliegtuigId && !this.regCalls.has(vliegtuigId)) {
      try {
        await this.loginService.zorgVoorSessie();
        const vliegtuigen = await this.getObjects<VliegtuigRecord>('Vliegtuigen');
        this.regCalls = new Map(vliegtuigen.map((v) => [v.ID, v.REG_CALL ?? '']));
      } catch (err) {
        this.logger.warn(`REG_CALL van vliegtuig ${vliegtuigId} ophalen mislukt: ${err}`);
      }
    }
    return `${start.ID} ${(vliegtuigId && this.regCalls.get(vliegtuigId)) || ''}`.trim();
  }

  private async verwerk(start: StartRecord): Promise<void> {
    const aanduiding = await this.aanduiding(start);
    try {
      await this.verstuur(start.GUID, aanduiding);
    } catch (err) {
      this.logger.error(`Bericht over start ${aanduiding} mislukt: ${err}`);
      await this.errorMailService.sendError(`Bericht over start ${aanduiding} mislukt`, err);
    }
  }

  private async verstuur(guid: string, aanduiding: string): Promise<void> {
    await this.loginService.zorgVoorSessie();

    // de start opnieuw ophalen: met de namen, en met correcties die tijdens het wachten gedaan zijn
    const [start] = await this.getObjects<StartRecord>('Startlijst', { GUID: guid, DATUM: toYmd(new Date()) });
    if (!start || !this.komtInAanmerking(start)) {
      this.logger.log(`Start ${aanduiding} is intussen gewijzigd of verwijderd, geen bericht`);
      return;
    }

    const lidIds = new Set([start.VLIEGER_ID, start.INZITTENDE_ID].filter((lidId) => !!lidId));
    if (!lidIds.size) {
      this.logger.log(`Start ${aanduiding} heeft geen vlieger of inzittende uit het ledenbestand, geen bericht`);
      return;
    }

    // Helios.js filtert niet op ID (alleen op GUID): de hele ledenlijst ophalen en de leden daarin opzoeken
    const leden = (await this.getObjects<LidRecord>('Leden')).filter((lid) => lidIds.has(lid.ID ?? null));
    const text = this.builder.buildText(start);

    for (const lid of leden) {
      const email = chatAdres(lid);
      if (!email) {
        this.logger.log(`${lid.NAAM} heeft geen Google account met licentie, geen bericht over start ${aanduiding}`);
        continue;
      }
      // een fout bij de vlieger mag het bericht aan de inzittende niet tegenhouden
      try {
        await this.googleService.sendDirectMessage({ email, text });
        this.logger.log(`Bericht over start ${aanduiding} verwerkt: ${lid.NAAM} [${email}]`);
      } catch (error) {
        this.logger.error(`Bericht over start ${aanduiding} naar ${lid.NAAM} (${email}) mislukt: ${(error as Error)?.message ?? error}`);
      }
    }
  }

  private async getObjects<T>(tabel: string, params: Record<string, string> = {}): Promise<T[]> {
    const response = await this.apiService.get<GetObjectsResponse<T>>(`${tabel}/GetObjects`, params);
    return response.dataset ?? [];
  }
}
