import { Injectable, Logger } from '@nestjs/common';
import { toDutchLongDate, toYmd } from '../common/date.util';
import { GoogleService } from '../google/google.service';
import { ApiService } from '../helios/apiservice/api.service';
import { LoginService } from '../helios/apiservice/login.service';
import { HerinneringDienstenBuilder } from './herinnering-diensten.builder';

interface GetObjectsResponse<T> {
  dataset?: T[];
}

interface RoosterRecord {
  CLUB_BEDRIJF?: boolean;
}

interface DienstRecord {
  TYPE_DIENST?: string;
  LID_ID?: number;
}

interface LidRecord {
  ID?: number;
  NAAM?: string;
  VOORNAAM?: string;
  GMAIL?: string | null;        // gebruikersnaam van het Google Workspace account (deel vóór de @)
  GOOGLE_LICENTIE?: boolean;    // false: account alleen om in te loggen
}

/** Het Google Workspace adres van een lid. GMAIL kan de gebruikersnaam of al een volledig adres zijn. */
function chatAdres(lid: LidRecord): string | undefined {
  const gmail = lid.GMAIL?.trim();
  if (!gmail || lid.GOOGLE_LICENTIE === false) {
    return undefined;
  }
  return gmail.includes('@') ? gmail : `${gmail}@${process.env.GOOGLE_DOMAIN || 'gezc.org'}`;
}

/**
 * Herinnering voor diensten. Op de avond vooraf krijgt elk lid met een dienst op de volgende dag een direct bericht
 * in Google Chat, mits het een clubdag is.
 */
@Injectable()
export class HerinneringDienstenWorkflowService {
  private readonly logger = new Logger(HerinneringDienstenWorkflowService.name);

  constructor(
    private readonly loginService: LoginService,
    private readonly apiService: ApiService,
    private readonly googleService: GoogleService,
    private readonly builder: HerinneringDienstenBuilder,
  ) {}

  async run(baseDate = new Date()): Promise<void> {
    // de herinnering gaat over de diensten van morgen
    const forDate = new Date(baseDate);
    forDate.setDate(forDate.getDate() + 1);

    const datum = toYmd(forDate);
    this.logger.log(`Start herinnering diensten, datum ${datum}`);

    await this.loginService.zorgVoorSessie();

    // alleen op clubdagen
    const [rooster] = await this.getObjects<RoosterRecord>('Rooster', { BEGIN_DATUM: datum, EIND_DATUM: datum });
    if (!rooster?.CLUB_BEDRIJF) {
      this.logger.log('Geen clubdag, geen herinnering nodig');
      return;
    }

    const diensten = await this.getObjects<DienstRecord>('Diensten', { DATUM: datum });
    if (!diensten.some((dienst) => dienst.LID_ID)) {
      this.logger.log('Geen diensten met een lid gevonden, geen herinneringen');
      return;
    }

    // Helios.js filtert niet op ID (alleen op GUID): de hele ledenlijst ophalen en de leden daarin opzoeken
    const leden = await this.getObjects<LidRecord>('Leden');
    const lidById = new Map(leden.map((lid) => [lid.ID, lid]));

    const datumString = toDutchLongDate(forDate);
    this.logger.log(`Versturen herinneringen voor ${datumString}`);

    for (const dienst of diensten) {
      // Dit zou niet mogen gebeuren, maar zonder lid kunnen we geen bericht sturen
      if (!dienst.LID_ID) {
        this.logger.warn(`Dienst zonder lid, ${JSON.stringify(dienst)}`);
        continue;
      }

      const lid = lidById.get(dienst.LID_ID);
      if (!lid) {
        this.logger.warn(`Lid ${dienst.LID_ID} niet gevonden, geen herinnering verstuurd`);
        continue;
      }

      const email = chatAdres(lid);
      if (!email) {
        this.logger.warn(`${lid.NAAM} heeft geen Google account met licentie, geen herinnering verstuurd`);
        continue;
      }

      const text = this.builder.buildText({
        voornaam: lid.VOORNAAM || lid.NAAM || '',
        datumString,
        typeDienst: dienst.TYPE_DIENST || '',
      });

      // een fout bij één lid mag de herinneringen aan de andere leden niet tegenhouden
      try {
        await this.googleService.sendDirectMessage({ email, text });
        this.logger.log(`Herinnering verwerkt: ${dienst.TYPE_DIENST}: ${lid.NAAM} [${email}]`);
      } catch (error) {
        this.logger.error(`Herinnering naar ${lid.NAAM} (${email}) mislukt: ${(error as Error)?.message ?? error}`);
      }
    }
  }

  private async getObjects<T>(tabel: string, params: Record<string, string> = {}): Promise<T[]> {
    const response = await this.apiService.get<GetObjectsResponse<T>>(`${tabel}/GetObjects`, params);
    return response.dataset ?? [];
  }
}
