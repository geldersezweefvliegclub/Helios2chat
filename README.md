# helios2chat

Koppeling (NestJS) tussen Helios.js en Google Chat. Een melding in het journaal van een vliegtuig of het rollend materieel
komt automatisch in de juiste Chat space.

De volledige beschrijving staat in de [handleiding van Helios.js, 10.2](https://geldersezweefvliegclub.github.io/Helios.js/400-chat.html).

## Wat doet helios2chat

1. **Helios → Google Chat.** Luistert via MQTT naar wijzigingen in Helios.js en plaatst een bericht als een journaal
   toegevoegd, aangepast of verwijderd wordt. Meldingen over een vliegtuig komen in de thread van dat vliegtuig.
2. **Berichten uit Google Chat.** Ontvangt via Pub/Sub de berichten en reacties van gebruikers in de Chat spaces. Opslaan in
   Helios is nog niet gemaakt.
3. **Herinnering voor een dienst.** Stuurt leden met een dienst op de volgende clubdag de avond vooraf een direct bericht.
4. **Bericht na een landing.** Stuurt de vlieger en de inzittende een direct bericht met de geregistreerde vlucht.

## Beginnen: de ontwikkelomgeving

**Nodig:** Git, Node.js 24 en een werkende Helios.js op je eigen computer, met de database en de MQTT broker in Docker. Hoe je
die opzet staat in de handleiding: [ontwikkelomgeving (3)](https://geldersezweefvliegclub.github.io/Helios.js/030-ontwikkelen.html) en [Helios.js starten (5)](https://geldersezweefvliegclub.github.io/Helios.js/050-starten.html).

1. **Haal de code op en installeer:**

   ```bash
   git clone https://github.com/geldersezweefvliegclub/helios2chat.git
   cd helios2chat
   npm install
   ```
2. **Maak een account voor de koppeling** in je eigen Helios: een lid met de inlognaam `helios2chat` en het lidtype
   *Systeem account*. Een wachtwoord is niet nodig.
3. **Maak een sleutel.** Lokaal draait Helios.js niet in Docker, dus voer dit uit in de map van **Helios.js**:

   ```bash
   (umask 077; npm run -s sleutel -- maak helios2chat "mijn computer" > ../helios2chat/helios-sleutel.pem)
   ```

   De `-s` is nodig, anders komt er ook tekst van npm in het bestand. Gebruik op Windows Git Bash, want PowerShell kan het
   bestand in een andere tekencodering opslaan.
4. **Maak de instellingen.** Kopieer `.env.example` naar `.env` en pas minimaal dit aan:

   ```ini
   HELIOS_URL=http://localhost:3000/
   HELIOS_USERNAME=helios2chat
   HELIOS_SLEUTEL_PATH=./helios-sleutel.pem
   MQTT_BROKER_URL=mqtt://localhost:1883
   GOOGLE_ADMIN_EMAIL=noreply@example.org
   VERZENDEN_CHAT=false
   GOOGLE_CREDENTIALS_PATH=./google-sa.json
   PORT=3001
   ```

   Helios.js gebruikt zelf poort 3000. Geef de koppeling daarom een andere poort, hier 3001.
5. **Google service account** (voor de Chat app en de foutmails): zet de JSON sleutel op de plek van
   `GOOGLE_CREDENTIALS_PATH`. Die krijg je van de beheerder van Google Workspace.
6. Kopieer `chat-koppelingen.json.example` naar `chat-koppelingen.json` (zie [Journaal → Google Chat](#journaal--google-chat)).
7. **Start de applicatie.** Die herstart vanzelf na een wijziging in de code:

   ```bash
   npm run start:dev
   ```
8. **Controleer.** In het logbestand staat `Ingelogd bij Helios` (met `LOGGER_FILE_DIR` en `LOGGER_FILE_LEVEL=verbose`), en
   [http://localhost:3001/Health](http://localhost:3001/Health) geeft HTTP 200. Lukt het inloggen niet, dan is dat 503 en staat de
   reden in de log van Helios.js.

> **Let op.** Chat berichten hebben een eigen schakelaar, los van `NODE_ENV`. Zet `VERZENDEN_CHAT=false`, anders plaats je berichten in de
> echte spaces.

Testen en bouwen:

```bash
npm test
npm run build
```

## Inloggen met een sleutel

helios2chat logt bij Helios.js in met een **privésleutel**, niet met een wachtwoord (`private_key_jwt`, zie de
[handleiding, 10.0](https://geldersezweefvliegclub.github.io/Helios.js/345-koppelingen-sleutel.html)).

- **Hoe het werkt.** De koppeling ondertekent met zijn privésleutel een verklaring die een minuut geldig is. Helios.js
  controleert die met de publieke sleutel en geeft een access token van 15 minuten. Iedere 10 minuten, en na een 401, logt de
  koppeling opnieuw in.
- **Waarom.** De sleutel zelf gaat nooit over het netwerk en Helios.js bewaart alleen de publieke helft. Een gelekte sleutel
  trek je in zonder dat de andere koppelingen er last van hebben.
- **Eén sleutel per koppeling.** De sleutel hoort bij het account in `HELIOS_USERNAME`, met het lidtype *Systeem account*.
  Gebruik per omgeving (ontwikkeling, test, productie) een andere sleutel.

**Maken**, op de server van Helios.js. De container heet hier `helios`, in het compose voorbeeld van de handleiding `dev-helios`:

```bash
(umask 077; docker exec helios sleutel maak helios2chat "omschrijving" > helios-sleutel.pem)
```

Helios.js toont de privésleutel één keer en bewaart hem niet. Door `>` komt hij in een bestand op de server, niet in de
container. Zet de plek van dat bestand in `HELIOS_SLEUTEL_PATH`.

**Bekijken, vervangen en intrekken:**

```bash
docker exec helios sleutel lijst                       # eerst de ingetrokken, daarna de actieve sleutels
docker exec helios sleutel intrekken <kenmerk>         # werkt direct
docker exec helios sleutel opruimen                    # alle ingetrokken sleutels definitief verwijderen
```

Een account mag twee actieve sleutels hebben, zodat je kunt vervangen zonder onderbreking: maak een nieuwe, zet die op de plek
van de oude en trek daarna de oude in.

> Zet de privésleutel nooit in git, in een image, in een e-mail of in een chat. `*.pem` staat in `.gitignore` en `.dockerignore`.

## Docker

De image `gezc/helios2chat:latest` staat op Docker Hub en wordt bij iedere push gebouwd. Voorbeeld van een `docker-compose.yml`:

```yaml
services:
  helios2chat:
    image: gezc/helios2chat:latest
    container_name: helios2chat
    restart: unless-stopped
    env_file: .env                 # de overige instellingen, zie .env.example
    environment:
      HELIOS_URL: "http://helios:3000/"
      HELIOS_USERNAME: "helios2chat"
      HELIOS_SLEUTEL_PATH: "/data/helios-sleutel.pem"
      GOOGLE_CREDENTIALS_PATH: "/data/google-sa.json"
      GOOGLE_CHAT_KOPPELINGEN: "/data/chat-koppelingen.json"
      MQTT_BROKER_URL: "mqtt://mosquitto:1883"
      INSTANCE: "Productie"
      MAIL_LOG_DIR: "/data/mail-log"
    volumes:
      - ./helios-sleutel.pem:/data/helios-sleutel.pem:ro
      - ./google-sa.json:/data/google-sa.json:ro
      - ./chat-koppelingen.json:/data/chat-koppelingen.json:ro
      - ./mail-log:/data/mail-log
    networks: [backend, proxy]

networks:
  backend:                         # hierin draaien Helios.js en de MQTT broker
    external: true
  proxy:                           # hierin draait Nginx Proxy Manager
    external: true
```

- **Eerst de bestanden, dan starten.** Maak `helios-sleutel.pem`, `google-sa.json`, `chat-koppelingen.json` en `.env` voordat je
  de container start. Bestaat een bestand niet, dan maakt Docker op die plek een lege map en werkt de koppeling niet. Hoe je dat
  herstelt staat in de [handleiding, 10.0.8](https://geldersezweefvliegclub.github.io/Helios.js/345-koppelingen-sleutel.html#overstappen).
- **Instellingen.** Begin op de server met een nieuwe kopie van `.env.example`, niet met de `.env` van je eigen computer.
- **E-mail.** In `.env.example` staat `NODE_ENV=development`: mail wordt dan niet verstuurd maar opgeslagen in `mail-log`. Zet voor
  productie `NODE_ENV=production`.
- **Namen.** `helios`, `mosquitto` en de netwerken zijn voorbeelden: gebruik de namen van je eigen installatie.
- **Controle.** `docker ps` toont `healthy` zodra de koppeling is ingelogd.

```bash
docker compose up -d
docker logs -f helios2chat
```

Een compleet voorbeeld met de database, Helios.js en alle koppelingen staat in de
[handleiding, 2.5](https://geldersezweefvliegclub.github.io/Helios.js/020-beginnen.html#compose). Zelf een image bouwen: `docker build -t helios2chat .`

## Projectstructuur

- `src/mqtt`: MQTT client; zet berichten op `gezc/helios` per tabel om naar een eigen event (`HeliosMqttEvent`), bv. `oper_journaal` → `mqtt.journaal` (zie `mqtt.events.ts`), net als in `helios-sync`.
- `src/helios`: Helios API/login services. De koppeling logt in met een verklaring, ondertekend met de privésleutel uit `HELIOS_SLEUTEL_PATH` (`Login/Systeem`), en krijgt een access token van 15 minuten. Iedere 10 minuten, en na een 401, wordt opnieuw ingelogd.
- `src/google`: Google Chat (berichten plaatsen als Chat app), Gmail (foutmeldingen) en `ChatKoppelingService` voor de spaces en threads uit `chat-koppelingen.json`.
- `src/core`: algemene functies zonder afhankelijkheden (`chatRegelAfbreking`, regelafbreking voor Google Chat).
- `src/common`: gedeelde services (foutmail naar ICT).
- `src/journaal`: bericht bij een wijziging in het journaal (`JournaalWorker` voor `mqtt.journaal`).
- `src/google/subscription`: ontvangt berichten van gebruikers in de Chat spaces (`ChatAbonnementService` voor het abonnement, `ChatBerichtOntvanger` voor Pub/Sub) en verstuurt ze als event `chat.bericht` (`ChatBerichtEvent`).
- `src/herinnering_diensten`: herinnering voor diensten (cron, workflow en tekst).
- `src/start_info`: bericht na een landing (`StartInfoWorker` voor `mqtt.startlijst`, en de tekst).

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

## Berichten uit Google Chat ontvangen

Ieder nieuw bericht van een gebruiker in de spaces uit `chat-koppelingen.json`, ook een gewone reactie in een thread, wordt in
de applicatie het event `chat.bericht` (`ChatBerichtEvent`). `isReactie` geldt voor een reactie in een thread en voor een
citaat; bij een citaat staat het geciteerde bericht in `citaat`. Opslaan in Helios is nog niet gemaakt. Berichten van Chat apps
worden overgeslagen; het aanpassen of verwijderen van een bericht wordt niet gemeld.

Google Chat zet een melding op een Pub/Sub topic, de applicatie haalt die op en leest het bericht met de Chat API. Het
abonnement per space maakt en verlengt de applicatie zelf.

Eenmalig instellen, in het Google Cloud project van de Chat app:

1. Zet de **Google Workspace Events API** en de **Cloud Pub/Sub API** aan.
2. Maak een topic en geef `chat-api-push@system.gserviceaccount.com` daarop de rol *Pub/Sub Publisher*.
3. Maak bij het topic een subscription (type *Pull*, acknowledgement deadline 60 seconden) en geef het service account daarop
   de rol *Pub/Sub Subscriber*.
4. Laat de beheerder van Google Workspace de scope `https://www.googleapis.com/auth/chat.app.messages.readonly` goedkeuren. Dit
   gaat via de Google Workspace Marketplace SDK, niet via domain-wide delegation: zie
   [Receive administrator approval](https://developers.google.com/workspace/chat/authenticate-authorize-chat-app#admin-approval).
5. Zet `GOOGLE_PUBSUB_TOPIC` en `GOOGLE_PUBSUB_SUBSCRIPTION` in `.env`.

Google staat per space één abonnement van de Chat app toe. Gebruik daarom overal hetzelfde topic, maar geef iedere installatie
een eigen subscription: anders krijgt maar één van beide een bericht.

## Herinnering voor diensten

Iedere avond om 20:00 (`CRON_HERINNERING_DIENSTEN`, tijdzone `CRON_TIMEZONE`) krijgt ieder lid met een dienst op de volgende
dag een direct bericht van de Chat app, als die dag een clubdag is. Dit vervangt de SMS herinnering van helios2email.

- Het bericht gaat naar het Google Workspace account van het lid (`GMAIL` + `@` + `GOOGLE_DOMAIN`, standaard `gezc.org`). Leden
  zonder account of zonder licentie (`GOOGLE_LICENTIE`) worden overgeslagen, met een waarschuwing in de log.
- Het service account heeft domain-wide delegation nodig voor scope `https://www.googleapis.com/auth/chat.spaces.create`, om
  het directe gesprek namens het lid te openen. De Chat app moet beschikbaar zijn voor alle leden.
- Met `VERZENDEN_CHAT=false` wordt niets verstuurd, alleen gelogd.

## Bericht na een landing

Wordt bij een bestaande start (`oper_startlijst`, `aanpassen`) de landingstijd voor het eerst ingevuld, dan krijgen de vlieger
en de inzittende een direct bericht van de Chat app, als de start van vandaag is en op het vliegveld `START_INFO_VLIEGVELD_ID`
(standaard 901, Terlet):

```
In de startadministratie hebben wij de volgende vlucht geregistreerd.

Vliegtuig: <registratie (callsign)>
Datum: <datum>
Starttijd: <tijd>
Landingstijd: <tijd>
Startmethode: <startmethode>
Vlieger: <naam>         (namen alleen als er een inzittende is; de waarden zijn vet)
Inzittende: <naam>
```

- Het bericht gaat `START_INFO_VERTRAGING_MINUTEN` (standaard 2) nadat de landingstijd is ingevuld. De start wordt dan opnieuw
  opgehaald, zodat correcties in het bericht staan. Hoe vaak de start in die tijd ook wijzigt, er gaat één bericht.
- Wordt tijdens het wachten de landingstijd gewist of de start verwijderd, dan gaat het bericht uit de wachtlijst. Wordt de
  landingstijd daarna weer ingevuld, dan begint de wachttijd opnieuw.
- De wachtende berichten staan alleen in het geheugen en vervallen bij een herstart.
- Voor het Google account en de rechten geldt hetzelfde als bij de herinnering voor diensten.

## Opmerkingen

- Chat berichten versturen kan uitgezet worden met `VERZENDEN_CHAT=false`. E-mail wordt alleen verstuurd met `NODE_ENV=production` (of `productie`); de Docker image zet dit zelf. Anders wordt iedere mail opgeslagen als HTML bestand in `MAIL_LOG_DIR` (standaard `./mail-log/`, wordt zo nodig aangemaakt), met een link in de log.
- Zonder `MQTT_BROKER_URL` start de service zonder MQTT (en zonder heartbeat).
- **Heartbeat:** na het opstarten, iedere minuut (cron, op seconde 0, alle applicaties tegelijk) en bij iedere ERROR in de log stuurt de service een heartbeat op `gezc/heartbeat/<applicatie>/<INSTANCE>`, retained (`{NAAM: '<applicatie>/<INSTANCE>', STATUS_GOED, TIJD, DETAILS: {UPTIME, VERSIE, LAATSTE_FOUT_TIJD, LAATSTE_FOUT}}`), zie `heartbeat.service.ts`, `heartbeat.bericht.ts` en `heartbeat.transport.ts` in de `mqtt` map. Bij netjes afsluiten volgt `Applicatie gestopt`; bij een onverwachte verbreking verstuurt de broker de Last Will (`STATUS_GOED: false`). Fouten worden een seconde gebufferd; meer dan 5 per seconde geeft `Heel veel fouten`. Helios.js toont de status via `SysteemStatus/GetSystemStatus` (handleiding 7.6). Een verbroken MQTT verbinding wordt iedere 5 seconden opnieuw opgezet. Geef iedere installatie een eigen `INSTANCE`.
- **Health:** `GET /Health` (zonder inloggen, poort `PORT`, standaard 3001) geeft het laatste heartbeat bericht: HTTP 200 als `STATUS_GOED`, anders 503, ook zonder MQTT (zie `health.controller.ts` in de `mqtt` map en handleiding 7.8). De Docker image gebruikt het als `HEALTHCHECK`.
