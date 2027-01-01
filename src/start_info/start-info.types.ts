/** Start zoals Startlijst/GetObjects hem teruggeeft (inclusief namen van de relaties). */
export interface StartRecord {
  ID: number;
  GUID: string;
  DATUM: string;                      // YYYY-MM-DD (in het MQTT bericht een ISO string)
  STARTTIJD: string | null;           // HH:mm
  LANDINGSTIJD: string | null;        // HH:mm
  VELD_ID: number | null;
  VLIEGTUIG_ID?: number;
  VLIEGER_ID: number | null;
  INZITTENDE_ID: number | null;
  VLIEGERNAAM: string | null;         // vrij ingevulde naam
  INZITTENDENAAM: string | null;
  VLIEGERNAAM_LID?: string | null;    // naam uit het ledenbestand
  INZITTENDENAAM_LID?: string | null;
  REG_CALL?: string;
  STARTMETHODE?: string | null;
}
