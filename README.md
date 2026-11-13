# helios2chat

NestJS service die Helios koppelt aan Google Chat, in twee richtingen:

1. **MQTT → Google Chat** — luistert naar Helios MQTT berichten (`gezc/helios`) en plaatst berichten in een Google Chat space.
2. **Google Chat → Helios** — ontvangt Google Chat events (HTTP endpoint van de Chat app) en roept de Helios REST API (helios.js) aan.

De business logica wordt later ingevuld; dit is de basis-opzet, gelijk aan `helios-sync` en `helios2email`.

## Project structure

- `src/mqtt`: MQTT client; zet berichten op `gezc/helios` om naar een `mqtt.helios` event (`HeliosMqttEvent`).
- `src/helios`: Helios API/login services.
- `src/google`: Google Chat (berichten plaatsen als Chat app) en Gmail (foutmeldingen).
- `src/common`: gedeelde services (foutmail naar ICT).
- `src/mqtt2chat`: worker die `mqtt.helios` events verwerkt en naar Google Chat post.
- `src/chat2helios`: `POST /chat/events` controller + service die Chat events naar de Helios API vertaalt. Requests worden gecontroleerd door `ChatAuthGuard` (Google ID token).

## Setup

1. Copy `.env.example` to `.env` and fill in the values.
2. Copy `helios.account.json.example` to `helios.account.json` and fill in the Helios credentials.
3. Place your Google service account JSON at the path configured in `GOOGLE_CREDENTIALS_PATH`.
4. Google Cloud console → Google Chat API → Configuration:
   - Connection settings: **HTTP endpoint URL** = `https://<host>/chat/events`
   - Zet dezelfde URL in `GOOGLE_CHAT_AUDIENCE`.
5. Install dependencies:

```bash
npm install
```

## Run locally

```bash
npm run start:dev
```

## Build

```bash
npm run build
npm start
```

## Notes

- Chat berichten versturen kan uitgezet worden met `VERZENDEN_CHAT=false`, e-mail met `VERZENDEN_EMAIL=false`.
- `GOOGLE_CHAT_VERIFY=false` zet de token-controle op `/chat/events` uit — alleen voor lokaal ontwikkelen.
- Zonder `MQTT_BROKER_URL` start de service zonder MQTT.
