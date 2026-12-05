import { HeliosMqttType } from '../mqtt/mqtt.types';

// topic waarop Helios.js iedere database wijziging publiceert (gezc/<queue>, zoals de PHP versie)
export const HELIOS_EVENTS_TOPIC = 'gezc/helios';

export const JOURNAAL_TABLE = 'oper_journaal';

export const TOEVOEGEN: HeliosMqttType = 'toevoegen';
export const AANPASSEN: HeliosMqttType = 'aanpassen';
export const VERWIJDERD: HeliosMqttType = 'verwijderd';
export const HERSTEL: HeliosMqttType = 'herstel';
export const ELIMINEER: HeliosMqttType = 'elimineer';
