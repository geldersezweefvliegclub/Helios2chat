import { Injectable } from '@nestjs/common';
import { StartRecord } from './start-info.types';

/** Naam uit het ledenbestand met de vrij ingevulde naam erachter, zoals in het logboek van Helios.js. */
function naam(lid?: string | null, vrij?: string | null): string {
  return lid && vrij && lid !== vrij ? `${lid} (${vrij})` : lid || vrij || '';
}

/** Regel met het label gewoon en de waarde vet. trim: '*waarde *' wordt door Google Chat niet als vet gezien. */
function regel(label: string, waarde?: string | null): string {
  const tekst = waarde?.trim();
  return tekst ? `${label}: *${tekst}*` : `${label}:`;
}

/** Bouwer voor de tekst van het bericht over een geregistreerde vlucht. */
@Injectable()
export class StartInfoBuilder {
  buildText(start: StartRecord): string {
    const regels = [
      'In de startadministratie hebben wij de volgende vlucht geregistreerd.',
      '',
      regel('Vliegtuig', start.REG_CALL),
      regel('Datum', start.DATUM.slice(0, 10).split('-').reverse().join('-')),
      regel('Starttijd', start.STARTTIJD),
      regel('Landingstijd', start.LANDINGSTIJD),
      regel('Startmethode', start.STARTMETHODE || 'onbekend'),
    ];

    // de namen alleen als er een inzittende is
    const inzittende = naam(start.INZITTENDENAAM_LID, start.INZITTENDENAAM);
    if (inzittende) {
      regels.push(regel('Vlieger', naam(start.VLIEGERNAAM_LID, start.VLIEGERNAAM) || 'onbekend'), regel('Inzittende', inzittende));
    }
    return regels.join('\n');
  }
}
