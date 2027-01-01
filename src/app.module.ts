import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import * as Joi from 'joi';
import { GoogleModule } from './google/google.module';
import { HeliosModule } from './helios/helios.module';
import { MqttModule } from './mqtt/mqtt.module';
import { JournaalModule } from './journaal/journaal.module';
import { SubscriptionModule } from './google/subscription/subscription.module';
import { HerinneringDienstenModule } from './herinnering_diensten/herinnering-diensten.module';
import { StartInfoModule } from './start_info/start-info.module';

@Module({
  imports: [
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: Joi.object({
        // HTTP
        PORT: Joi.number().default(3001),

        // MQTT
        MQTT_BROKER_URL: Joi.string().optional().allow(''),
        MQTT_TOPIC: Joi.string().empty('').default('gezc/helios'),   // leeg = gezc/helios
        MQTT_USERNAME: Joi.string().optional().allow(''),
        MQTT_PASSWORD: Joi.string().optional().allow(''),

        // Helios API
        HELIOS_URL: Joi.string().uri().required(),
        HELIOS_USERNAME: Joi.string().required(),
        HELIOS_SLEUTEL_PATH: Joi.string().required(),

        // Google (Chat app + Gmail)
        GOOGLE_CREDENTIALS_PATH: Joi.string().required(),
        GOOGLE_ADMIN_EMAIL: Joi.string().email().required(),
        GOOGLE_DOMAIN: Joi.string().optional().allow(''),   // domein van de GMAIL accounts, standaard gezc.org
        GOOGLE_CHAT_SPACE: Joi.string().optional().allow(''),
        VERZENDEN_CHAT: Joi.string().optional().allow(''),
        GOOGLE_CHAT_KOPPELINGEN: Joi.string().optional().allow(''),

        // Berichten uit Google Chat ontvangen via Pub/Sub, leeg = uit
        GOOGLE_PUBSUB_TOPIC: Joi.string().pattern(/^projects\/[^/]+\/topics\/[^/]+$/).optional().allow(''),
        GOOGLE_PUBSUB_SUBSCRIPTION: Joi.string().pattern(/^projects\/[^/]+\/subscriptions\/[^/]+$/).optional().allow(''),

        // Error notifications
        ICT_EMAIL: Joi.string().email().empty('').default('ict@gezc.org'),
        NODE_ENV: Joi.string().optional().allow(''),   // alleen production of productie verstuurt e-mail
        MAIL_LOG_DIR: Joi.string().optional().allow(''),   // niet verstuurde mails als HTML, standaard ./mail-log/

        // Cron
        CRON_TIMEZONE: Joi.string().optional(),
        CRON_HERINNERING_DIENSTEN: Joi.string().optional().allow(''),   // standaard 0 20 * * *

        // Bericht na een landing
        START_INFO_VLIEGVELD_ID: Joi.number().integer().empty('').default(901),         // 901 = Terlet
        START_INFO_VERTRAGING_MINUTEN: Joi.number().min(0).max(1440).empty('').default(2),

        // Logging
        LOGGER_SERVER_URL: Joi.string().optional().allow(''),
        LOGGER_API_KEY: Joi.string().optional().allow(''),
        LOGGER_FILE_DIR: Joi.string().optional().allow(''),     // logbestand, zie common/file-log.ts
        LOGGER_FILE_LEVEL: Joi.string().optional().allow(''),
        LOGGER_LEVEL: Joi.string().optional(),
        INSTANCE: Joi.string().optional().allow(''),
      }),
    }),
    GoogleModule,
    HeliosModule,
    MqttModule,
    JournaalModule,
    SubscriptionModule,
    HerinneringDienstenModule,
    StartInfoModule,
  ],
})
export class AppModule {}
