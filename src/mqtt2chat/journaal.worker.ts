import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { GoogleService } from '../google/google.service';
import { ApiService } from '../helios/apiservice/api.service';
import { LoginService } from '../helios/apiservice/login.service';
import { HeliosMqttEvent, MQTT_JOURNAAL } from '../mqtt/mqtt.events';
import { AANPASSEN, ELIMINEER, HERSTEL, TOEVOEGEN, VERWIJDERD } from '../common/helios-const';
import { ErrorMailService } from '../common/error-mail.service';
import { ChatKoppelingService } from './services/chat-koppeling.service';

/** Journaal record zoals Journaal/GetObjects het teruggeeft (inclusief namen van de relaties). */
interface JournaalRecord {
  ID: number;
  GUID: string;
  DATUM: string;
  VLIEGTUIG_ID: number | null;
  ROLLEND_ID: number | null;
  TITEL: string | null;
  OMSCHRIJVING: string | null;
  CATEGORIE: string | null;
  STATUS: string | null;
  MELDER: string | null;
  TECHNICUS: string | null;
  AFGETEKEND: string | null;
  ROLLEND: string | null;
  REG_CALL: string | null;
}

interface GetObjectsResponse<T> {
  dataset: T[];
}

type Actie = 'NIEUW' | 'AANGEPAST' | 'VERWIJDERD' | 'HERSTELD';

/**
 * Luistert naar Helios journaal events (oper_journaal, event MQTT_JOURNAAL) en zet ze om naar Google Chat berichten.
 *  - vliegtuig: reactie in de thread van het vliegtuig in de space Vliegtuigen
 *  - rollend materieel: nieuw bericht in de space Rollend
 */
@Injectable()
export class JournaalWorker {
  private readonly logger = new Logger(JournaalWorker.name);
  // events worden een voor een verwerkt, zodat de volgorde in Chat klopt en er per vliegtuig maar een thread
  // aangemaakt wordt als er twee events tegelijk binnenkomen
  private wachtrij: Promise<void> = Promise.resolve();

  constructor(
    private readonly googleService: GoogleService,
    private readonly apiService: ApiService,
    private readonly loginService: LoginService,
    private readonly koppelingService: ChatKoppelingService,
    private readonly errorMailService: ErrorMailService,
  ) {}

  // ---------------------------------------------------------------------------
  // Event handler
  // ---------------------------------------------------------------------------

  @OnEvent(MQTT_JOURNAAL, { async: true })
  async onJournaalGewijzigd(event: HeliosMqttEvent): Promise<void> {
    this.logger.debug(`Journaal event: ${event.type} (id: ${event.recordId})`);

    const verwerk = async () => {
      try {
        await this.verwerkEvent(event);
      } catch (err) {
        this.logger.error(`Journaal ${event.type} (id: ${event.recordId}) naar Chat mislukt: ${err}`);
        await this.errorMailService.sendError(`MQTT → Chat: journaal ${event.type} (id: ${event.recordId}) mislukt`, err);
      }
    };
    this.wachtrij = this.wachtrij.then(verwerk);
    await this.wachtrij;
  }

  private async verwerkEvent(event: HeliosMqttEvent): Promise<void> {
    switch (event.type) {
      case TOEVOEGEN:
        await this.verstuur('NIEUW', event.resultaat, false);
        break;
      case AANPASSEN:
        await this.verstuur('AANGEPAST', event.resultaat, false);
        break;
      case VERWIJDERD:
        await this.verstuur('VERWIJDERD', event.voor, true);
        break;
      case HERSTEL:
        await this.verstuur('HERSTELD', event.resultaat, false);
        break;
      case ELIMINEER:
        // geen bericht: permanent verwijderen volgt altijd op een eerder VERWIJDERD bericht
        break;
      default:
        this.logger.warn(`Onbekend journaal event type: ${event.type}`);
        break;
    }
  }

  private async verstuur(actie: Actie, record: Record<string, unknown> | null, verwijderd: boolean): Promise<void> {
    const id = record?.ID as number | undefined;
    const guid = record?.GUID as string | undefined;      // Helios.js zoekt een record op met de GUID, niet met het ID
    if (!record || !id || !guid) {
      this.logger.warn(`Journaal ${actie} zonder record`);
      return;
    }

    const journaal = await this.ophalen(id, guid, record.DATUM as string | undefined, verwijderd);
    const tekst = this.maakTekst(actie, journaal);

    if (journaal.VLIEGTUIG_ID) {
      await this.verstuurVliegtuig(journaal, tekst);
    } else if (journaal.ROLLEND_ID) {
      await this.verstuurRollend(tekst);
    } else {
      this.logger.warn(`Journaal ${id} heeft geen vliegtuig en geen rollend materieel`);
    }
  }

  /** Haal het journaal op via de Helios API, inclusief namen van categorie, technicus, aftekenaar, etc. */
  private async ophalen(id: number, guid: string, datum: string | undefined, verwijderd: boolean): Promise<JournaalRecord> {
    // alleen inloggen als er nog geen sessie is; een verlopen token vernieuwt de ApiService zelf (401)
    await this.loginService.zorgVoorSessie();

    const params: Record<string, string> = { GUID: guid, VERWIJDERD: String(verwijderd) };
    // zonder datum filtert GetObjects op het huidige jaar. DATUM komt als ISO string (UTC), de API wil YYYY-MM-DD;
    // daarom een bereik van een dag ervoor t/m een dag erna i.v.m. de tijdzone
    const dag = datum ? new Date(`${datum.slice(0, 10)}T12:00:00Z`) : undefined;
    if (dag && !isNaN(dag.getTime())) {
      const verschuif = (dagen: number) => new Date(dag.getTime() + dagen * 86_400_000).toISOString().slice(0, 10);
      params.BEGIN_DATUM = verschuif(-1);
      params.EIND_DATUM = verschuif(1);
    }

    const response = await this.apiService.get<GetObjectsResponse<JournaalRecord>>('Journaal/GetObjects', params);
    const journaal = response.dataset?.[0];
    if (!journaal) {
      throw new Error(`Journaal ${id} niet gevonden in Helios`);
    }
    return journaal;
  }

  /** Vliegtuig: reactie in de thread van het vliegtuig. Zonder koppeling wordt een eigen thread per vliegtuig gebruikt. */
  private async verstuurVliegtuig(journaal: JournaalRecord, tekst: string): Promise<void> {
    const vliegtuigId = journaal.VLIEGTUIG_ID as number;
    const koppeling = this.koppelingService.vliegtuigThread(vliegtuigId);

    if (koppeling) {
      await this.googleService.sendChatMessage({
        space: koppeling.space,
        threadName: koppeling.thread,
        text: tekst,
        replyOption: 'REPLY_MESSAGE_OR_FAIL',
      });
      return;
    }

    const space = this.koppelingService.vliegtuigenSpace();
    if (!space) {
      throw new Error(`Geen Google Chat space voor vliegtuigen geconfigureerd (journaal ${journaal.ID})`);
    }

    this.logger.warn(`Geen thread gekoppeld aan vliegtuig ${journaal.REG_CALL} (ID ${vliegtuigId}), eigen thread wordt gebruikt`);
    const threadKey = `vliegtuig-${vliegtuigId}`;
    try {
      await this.googleService.sendChatMessage({ space, threadKey, text: tekst, replyOption: 'REPLY_MESSAGE_OR_FAIL' });
    } catch (err) {
      // alleen als de thread nog niet bestaat (NOT_FOUND) een nieuwe beginnen; andere fouten (rechten, quota,
      // netwerk) gaan door naar de foutafhandeling, anders komen er bij een storing dubbele kopberichten
      if (!this.isThreadNietGevonden(err)) {
        throw err;
      }
      // eerst een bericht met de naam van het vliegtuig, daarna de reactie
      await this.googleService.sendChatMessage({ space, threadKey, text: `**${journaal.REG_CALL}**` });
      await this.googleService.sendChatMessage({ space, threadKey, text: tekst, replyOption: 'REPLY_MESSAGE_OR_FAIL' });
    }
  }

  /** Geeft de Chat API aan dat de thread (nog) niet bestaat? De googleapis client zet de HTTP status in code. */
  private isThreadNietGevonden(err: unknown): boolean {
    const fout = err as { code?: number | string; status?: number };
    return fout?.code === 404 || fout?.code === '404' || fout?.status === 404;
  }

  /** Rollend materieel: nieuw bericht (geen reactie) in de space Rollend. */
  private async verstuurRollend(tekst: string): Promise<void> {
    const space = this.koppelingService.rollendSpace();
    if (!space) {
      throw new Error('Geen Google Chat space voor rollend materieel geconfigureerd');
    }
    await this.googleService.sendChatMessage({ space, text: tekst });
  }

  /**
   * **NIEUW**
   * Titel: **Kapotte band**
   * Defect
   * vrije tekst
   *
   * Beoordeeld: Jan Jansen
   * Afgetekend: Piet Pietersen
   */
  private maakTekst(actie: Actie, journaal: JournaalRecord): string {
    const regels: string[] = [];

    regels.push(journaal.ROLLEND_ID && journaal.ROLLEND ? `JOURNAAL **${actie}**  ${journaal.ROLLEND}` : `**${actie}**`);
    // trim: '**titel **' wordt door Google Chat niet als vet gezien
    regels.push(`Titel: **${journaal.TITEL?.trim() ?? ''}**`);
    if (journaal.CATEGORIE) regels.push(journaal.CATEGORIE);
    if (journaal.OMSCHRIJVING?.trim()) regels.push(...journaal.OMSCHRIJVING.trim().split(/\r?\n/));

    const personen: string[] = [];
    if (journaal.TECHNICUS) personen.push(`Beoordeeld: ${journaal.TECHNICUS}`);
    if (journaal.AFGETEKEND) personen.push(`Afgetekend: ${journaal.AFGETEKEND}`);
    if (personen.length) regels.push('', ...personen);

    return regels.join('\n');
  }
}
