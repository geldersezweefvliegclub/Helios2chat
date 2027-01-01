import { HeliosMqttType } from './mqtt.types';

// één event per Helios tabel, MqttService bepaalt aan de hand van de tabel welk event verstuurd wordt
export const MQTT_JOURNAAL = 'mqtt.journaal';
export const MQTT_STARTLIJST = 'mqtt.startlijst';

export class HeliosMqttEvent {
  constructor(
     public readonly type: HeliosMqttType,
     public readonly voor: Record<string, unknown> | null,
     public readonly resultaat: Record<string, unknown> | null,
     public readonly recordId: number | undefined,
  ) {}
}

// verstuurd door MqttService na iedere geslaagde (her)verbinding met de broker
export const MQTT_VERBONDEN = 'mqtt.verbonden';
