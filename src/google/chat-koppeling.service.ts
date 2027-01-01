import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'node:fs';
import { GoogleService } from './google.service';

export interface ChatLocatie {
  space: string;   // spaces/AAAAxxxxxxx
  thread?: string; // spaces/AAAAxxxxxxx/threads/BBBBxxxx
}

export const CHAT_KOPPELINGEN_FILE = 'chat-koppelingen.json';

/** Inhoud van chat-koppelingen.json, zie chat-koppelingen.json.example. Links via Google Chat → Link kopiëren. */
interface ChatKoppelingenBestand {
  // gebruiker die lid is van de spaces; de Chat app voegt zichzelf namens deze gebruiker toe
  beheerder?: string;
  vliegtuigen?: {
    // link naar de space Vliegtuigen
    space?: string;
    // per vliegtuig de link naar het bericht waarop gereageerd wordt; leeg = app maakt zelf een thread aan
    mappings?: { id: number; naam?: string; bericht?: string }[];
  };
  rollend?: {
    // link naar de space Rollend
    space?: string;
  };
}

/**
 * Bepaalt naar welke Google Chat space/thread een Helios record moet, op basis van chat-koppelingen.json
 * (pad via GOOGLE_CHAT_KOPPELINGEN). Wordt bij het opstarten gelezen; na aanpassen is een herstart nodig.
 * Bij het opstarten voegt de Chat app zichzelf toe aan alle geconfigureerde spaces (namens "beheerder").
 */
@Injectable()
export class ChatKoppelingService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ChatKoppelingService.name);

  private readonly beheerder?: string;
  private readonly vliegtuigen?: ChatLocatie;
  private readonly rollend?: ChatLocatie;
  private readonly vliegtuigThreads = new Map<number, ChatLocatie>();

  constructor(
    private readonly configService: ConfigService,
    private readonly googleService: GoogleService,
  ) {
    const file = this.configService.get<string>('GOOGLE_CHAT_KOPPELINGEN') || CHAT_KOPPELINGEN_FILE;
    const config = this.lees(file);

    this.beheerder = config.beheerder || undefined;
    this.vliegtuigen = this.parseLink(config.vliegtuigen?.space, `${file}: vliegtuigen.space`);
    this.rollend = this.parseLink(config.rollend?.space, `${file}: rollend.space`);

    for (const mapping of config.vliegtuigen?.mappings ?? []) {
      const naam = `${file}: vliegtuig ${mapping.id} ${mapping.naam ?? ''}`.trim();
      if (!Number.isInteger(mapping.id)) {
        throw new Error(`${naam}: id ontbreekt of is geen getal`);
      }
      const locatie = this.parseLink(mapping.bericht, naam);
      if (!locatie) continue; // geen link: app maakt zelf een thread aan
      if (!locatie.thread) {
        throw new Error(`${naam}: '${mapping.bericht}' is een link naar de space, niet naar een bericht`);
      }
      this.vliegtuigThreads.set(mapping.id, locatie);
    }
  }

  async onApplicationBootstrap(): Promise<void> {
    const spaces = this.spaces();
    if (!spaces.length) return;

    const beheerder = this.beheerder;
    if (!beheerder) {
      this.logger.warn('Geen beheerder in chat koppelingen, Chat app wordt niet automatisch aan spaces toegevoegd');
      return;
    }
    if (this.configService.get<string>('VERZENDEN_CHAT') === 'false') return;

    for (const space of spaces) {
      try {
        const toegevoegd = await this.googleService.voegAppToeAanSpace({ space, email: beheerder });
        this.logger.log(toegevoegd ? `Chat app toegevoegd aan ${space}` : `Chat app is al lid van ${space}`);
      } catch (err) {
        this.logger.error(`Chat app toevoegen aan ${space} namens ${beheerder} mislukt: ${(err as Error).message}`);
      }
    }
  }

  /** Alle geconfigureerde spaces, zonder dubbele. */
  spaces(): string[] {
    const spaces = new Set<string>();
    if (this.vliegtuigen) spaces.add(this.vliegtuigen.space);
    if (this.rollend) spaces.add(this.rollend.space);
    this.vliegtuigThreads.forEach((l) => spaces.add(l.space));
    return [...spaces];
  }

  vliegtuigenSpace(): string | undefined {
    return this.vliegtuigen?.space;
  }

  vliegtuigThread(vliegtuigId: number): ChatLocatie | undefined {
    return this.vliegtuigThreads.get(vliegtuigId);
  }

  rollendSpace(): string | undefined {
    return this.rollend?.space;
  }

  private lees(file: string): ChatKoppelingenBestand {
    if (!fs.existsSync(file)) {
      this.logger.warn(`Chat koppelingen bestand niet gevonden: ${file}`);
      return {};
    }
    try {
      return JSON.parse(fs.readFileSync(file, { encoding: 'utf8' })) as ChatKoppelingenBestand;
    } catch (err) {
      throw new Error(`Chat koppelingen bestand ${file} ongeldig: ${(err as Error).message}`);
    }
  }

  /**
   * Zet een Google Chat link om naar space (en thread). Ondersteunt:
   *   https://chat.google.com/room/AAAAxxxx[/BBBBxxxx][?cls=..]
   *   https://mail.google.com/chat/u/0/#chat/space/AAAAxxxx[/BBBBxxxx]
   *   spaces/AAAAxxxx[/threads/BBBBxxxx]
   */
  private parseLink(link: string | undefined, naam: string): ChatLocatie | undefined {
    const waarde = link?.trim();
    if (!waarde) return undefined;

    const match =
      waarde.match(/^spaces\/([^/]+)(?:\/threads\/([^/]+))?$/) ??
      waarde.match(/\/(?:room|space)\/([^/?#]+)(?:\/([^/?#]+))?/);
    if (!match) {
      throw new Error(`${naam}: '${waarde}' is geen geldige Google Chat link`);
    }

    const space = `spaces/${match[1]}`;
    return { space, thread: match[2] ? `${space}/threads/${match[2]}` : undefined };
  }
}
