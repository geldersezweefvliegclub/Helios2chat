import { Injectable } from '@nestjs/common';

/** Bouwer voor de tekst van de herinnering voor een dienst. */
@Injectable()
export class HerinneringDienstenBuilder {
  /** Genereert de tekst met voornaam, leesbare datum en het type dienst. */
  buildText(input: { voornaam: string; datumString: string; typeDienst: string }): string {
    return [
      `Beste ${input.voornaam},`,
      '',
      `Morgen ${input.datumString} staat voor jou de dienst ${input.typeDienst} ingeroosterd.`,
      'Dit bericht sturen we als herinnering.',
      '',
      'Tot morgen',
    ].join('\n');
  }
}
