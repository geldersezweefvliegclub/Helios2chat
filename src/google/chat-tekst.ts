/**
 * Google Chat leest de tekst van een bericht als Markdown: **vet**, *cursief*, `code`.
 * Daarnaast: een enkele '\n' wordt een spatie. Twee spaties voor de
 * '\n' geven een harde regelafbreking; een lege regel blijft een witregel.
 * Zet gewone tekst met '\n' om zodat iedere regel ook in Google Chat op een eigen regel staat.
 */
export function chatRegelAfbreking(tekst: string): string {
  const regels = tekst.split(/\r?\n/);
  return regels
    .map((regel, i) => {
      const volgende = regels[i + 1];
      const leeg = regel.trim() === '';
      return leeg || volgende === undefined || volgende.trim() === '' ? regel.trimEnd() : `${regel.trimEnd()}  `;
    })
    .join('\n');
}
