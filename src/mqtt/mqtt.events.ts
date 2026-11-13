import { HeliosMqttType } from './mqtt.types';

export const MQTT_HELIOS = 'mqtt.helios';

export class HeliosMqttEvent {
  constructor(
     public readonly type: HeliosMqttType,
     public readonly table: string,
     public readonly voor: Record<string, unknown> | null,
     public readonly resultaat: Record<string, unknown> | null,
     public readonly recordId: number | undefined,
  ) {}
}
