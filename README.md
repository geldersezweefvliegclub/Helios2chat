# helios2chat

NestJS service die Helios koppelt aan Google Chat, in twee richtingen:

1. **MQTT → Google Chat** — luistert naar de Helios.js database events (`gezc/helios`) en plaatst berichten in een Google Chat space.
2. **Google Chat → Helios** — ontvangt Google Chat events (HTTP endpoint van de Chat app) en roept de Helios REST API (helios.js) aan.

De business logica wordt later ingevuld; dit is de basis-opzet, gelijk aan `helios-sync` en `helios2email`.

## Project structure

- `src/mqtt`: MQTT client; zet berichten op `gezc/helios` per tabel om naar een eigen event (`HeliosMqttEvent`), bv. `oper_journaal` → `mqtt.journaal` (zie `mqtt.events.ts`), net als in `helios-sync`.
- `src/helios`: Helios API/login services. De koppeling blijft ingelogd bij Helios.js, net als de starttoren: bij de eerste aanroep wordt één keer ingelogd (`Login/Login`, Basic auth met `HELIOS_USERNAME`/`HELIOS_PASSWORD`), daarna wordt het access token iedere 10 minuten vernieuwd met het refresh token (`Login/refresh`). Geeft een aanroep toch een 401, dan wordt het token vernieuwd en de aanroep herhaald; alleen als vernieuwen niet lukt wordt opnieuw ingelogd.
- `src/google`: Google Chat (berichten plaatsen als Chat app) en Gmail (foutmeldingen).
- `src/common`: gedeelde services (foutmail naar ICT).
- `src/mqtt2chat`: workers die met `@OnEvent` naar de MQTT events luisteren en naar Google Chat posten, één worker per tabel (`JournaalWorker` voor `mqtt.journaal`).
- `src/chat2helios`: `POST /chat/events` controller + service die Chat events naar de Helios API vertaalt. Requests worden gecontroleerd door `ChatAuthGuard` (Google ID token).

## Setup

1. Copy `.env.example` to `.env` and fill in the values.
2. Fill in `HELIOS_URL`, `HELIOS_USERNAME` and `HELIOS_PASSWORD` in `.env` (the Helios.js account of this koppeling).
3. Copy `chat-koppelingen.json.example` to `chat-koppelingen.json` (zie *Journaal → Google Chat*).
4. Place your Google service account JSON at the path configured in `GOOGLE_CREDENTIALS_PATH`.
5. Google Cloud console → Google Chat API → Configuration:
   - Connection settings: **HTTP endpoint URL** = `https://<host>/chat/events`
   - Zet dezelfde URL in `GOOGLE_CHAT_AUDIENCE`.
6. Install dependencies:

```bash
npm install
```

Tests (o.a. inloggen en vernieuwen van de Helios sessie tegen een nep Helios.js server):

```bash
npm test
```

## Journaal → Google Chat

Bij toevoegen, aanpassen en verwijderen van een journaal (`oper_journaal`) wordt een bericht geplaatst:

```
**NIEUW** | **AANGEPAST** | **VERWIJDERD**
Titel: **<titel>**
<categorie>
<omschrijving>

Beoordeeld: <technicus>
Afgetekend: <afgetekend door>
```

De namen worden opgehaald met `Journaal/GetObjects` van de Helios API.

Configuratie in `chat-koppelingen.json` (pad via `GOOGLE_CHAT_KOPPELINGEN`, zie `chat-koppelingen.json.example`),
met links uit Google Chat (*Link kopiëren*). Na aanpassen is een herstart nodig.

```json
{
  "beheerder": "ict@gezc.org",
  "vliegtuigen": {
    "space": "https://chat.google.com/room/<SPACE>",
    "mappings": [
      { "id": 224, "naam": "PH-1058 (E1)", "bericht": "https://chat.google.com/room/<SPACE>/<THREAD>" }
    ]
  },
  "rollend": { "space": "https://chat.google.com/room/<SPACE>" }
}
```

- **Vliegtuig**: reactie in de thread van het bericht in `mappings` (`id` = VLIEGTUIG_ID, `naam` is alleen ter info).
  Is `bericht` leeg of ontbreekt het vliegtuig, dan maakt de app zelf een thread per vliegtuig aan in `vliegtuigen.space`.
- **Rollend materieel**: nieuw bericht (geen reactie) in `rollend.space`.

Bij het opstarten voegt de Chat app zichzelf toe aan alle geconfigureerde spaces, namens `beheerder`.
Die gebruiker moet lid zijn van de spaces en het service account heeft domain-wide delegation nodig voor scope
`https://www.googleapis.com/auth/chat.memberships.app`.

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

- Chat berichten versturen kan uitgezet worden met `VERZENDEN_CHAT=false`. E-mail wordt alleen verstuurd met `NODE_ENV=production` (of `productie`); de Docker image zet dit zelf. Anders wordt iedere mail opgeslagen als HTML bestand in `MAIL_LOG_DIR` (standaard `./mail-log/`, wordt zo nodig aangemaakt), met een link in de log.
- `GOOGLE_CHAT_VERIFY=false` zet de token-controle op `/chat/events` uit — alleen voor lokaal ontwikkelen.
- Zonder `MQTT_BROKER_URL` start de service zonder MQTT (en zonder heartbeat).
- **Heartbeat:** na het opstarten, iedere minuut (cron, op seconde 0, alle applicaties tegelijk) en bij iedere ERROR in de log stuurt de service een heartbeat op `gezc/heartbeat/<applicatie>/<INSTANCE>`, retained (`{NAAM: '<applicatie>/<INSTANCE>', STATUS_GOED, TIJD, DETAILS: {UPTIME, VERSIE, LAATSTE_FOUT_TIJD, LAATSTE_FOUT}}`), zie `heartbeat.service.ts`, `heartbeat.bericht.ts` en `heartbeat.transport.ts` in de `mqtt` map. Bij netjes afsluiten volgt `Applicatie gestopt`; bij een onverwachte verbreking verstuurt de broker de Last Will (`STATUS_GOED: false`). Fouten worden een seconde gebufferd; meer dan 5 per seconde geeft `Heel veel fouten`. Helios.js toont de status via `SysteemStatus/GetSystemStatus` (handleiding 7.6). Een verbroken MQTT verbinding wordt iedere 5 seconden opnieuw opgezet. Geef iedere installatie een eigen `INSTANCE`.
- **Health:** `GET /Health` (zonder inloggen, poort `PORT`, standaard 3001) geeft het laatste heartbeat bericht: HTTP 200 als `STATUS_GOED`, anders 503, ook zonder MQTT (zie `health.controller.ts` in de `mqtt` map en handleiding 7.8). De Docker image gebruikt het als `HEALTHCHECK`.
