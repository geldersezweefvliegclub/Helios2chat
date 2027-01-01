/** De velden van een lid die nodig zijn om een direct bericht te sturen. */
export interface ChatLid {
  GMAIL?: string | null;        // gebruikersnaam van het Google Workspace account (deel vóór de @)
  GOOGLE_LICENTIE?: boolean;    // false: account alleen om in te loggen
}

/** Het Google Workspace adres van een lid. GMAIL kan de gebruikersnaam of al een volledig adres zijn. */
export function chatAdres(lid: ChatLid): string | undefined {
  const gmail = lid.GMAIL?.trim();
  if (!gmail || lid.GOOGLE_LICENTIE === false) {
    return undefined;
  }
  return gmail.includes('@') ? gmail : `${gmail}@${process.env.GOOGLE_DOMAIN || 'gezc.org'}`;
}
