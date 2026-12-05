// types zoals Helios.js ze op gezc/helios publiceert (zie MqttEventsListener in Helios.js). Op hetzelfde topic
// komen ook andere berichten (bv. factuur_upload van FacturenService); die worden per tabel genegeerd:
//   toevoegen  - AddObject
//   aanpassen  - UpdateObject
//   verwijderd - DeleteObject (soft delete, VERWIJDERD van false naar true)
//   herstel    - RestoreObject (VERWIJDERD van true naar false)
//   elimineer  - RemoveObject (permanent verwijderd)
export type HeliosMqttType = 'toevoegen' | 'aanpassen' | 'verwijderd' | 'herstel' | 'elimineer';

export interface RawMqttMessage {
   type: HeliosMqttType;
   table: string;
   data: RawHeliosMqttData;
   timestamp: string; // lokale tijd 'YYYY-MM-DD HH:mm:ss', zoals de PHP versie
}

export interface RawHeliosMqttData {
   voor?: Record<string, unknown>[];
   data?: Record<string, unknown>;
   resultaat?: Record<string, unknown>[];
   record_id?: number;
   record_guid?: string | null;   // de GUID van het record, om het op te vragen bij Helios.js (GetObject?GUID=)
}
