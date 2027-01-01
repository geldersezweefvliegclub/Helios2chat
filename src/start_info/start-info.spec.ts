// Test van het bericht na een landing, met een nep Helios API en een nep Google Chat.
import 'reflect-metadata';
import { test, TestContext } from 'node:test';
import * as assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';
import { HeliosMqttEvent } from '../mqtt/mqtt.events';
import { HeliosMqttType } from '../mqtt/mqtt.types';
import { StartInfoBuilder } from './start-info.builder';
import { StartInfoWorker } from './start-info.worker';

Logger.overrideLogger(false);

const MINUUT = 60_000;
// zoals op de MQTT bus
const VOOR = { ID: 7, GUID: 'g7', DATUM: '2027-06-05T00:00:00.000Z', VELD_ID: 901, VLIEGTUIG_ID: 224, LANDINGSTIJD: null };
const NA = { ...VOOR, LANDINGSTIJD: '1970-01-01T13:51:00.000Z' };
// zoals uit Startlijst/GetObjects
const START = {
  ID: 7, GUID: 'g7', DATUM: '2027-06-05', STARTTIJD: '13:40', LANDINGSTIJD: '13:51', VELD_ID: 901,
  VLIEGER_ID: 1, INZITTENDE_ID: null as number | null, VLIEGERNAAM: null, INZITTENDENAAM: null as string | null,
  VLIEGERNAAM_LID: 'Jan Jansen', INZITTENDENAAM_LID: null as string | null, REG_CALL: 'PH-1058 (E1)', STARTMETHODE: 'Lierstart',
};
const SOLO = 'In de startadministratie hebben wij de volgende vlucht geregistreerd.\n\nVliegtuig: *PH-1058 (E1)*\n' +
  'Datum: *05-06-2027*\nStarttijd: *13:40*\nLandingstijd: *13:51*\nStartmethode: *Lierstart*';
const LEDEN = [
  { ID: 1, NAAM: 'Jan Jansen', GMAIL: 'jan@example.org' },
  { ID: 2, NAAM: 'Piet Pietersen', GMAIL: 'piet@example.org' },
  { ID: 3, NAAM: 'Ander lid', GMAIL: 'ander@example.org' },
];

function maak(t: TestContext, data: { starts?: object[]; weiger?: string; config?: Record<string, number>; apiFout?: boolean } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date(2027, 5, 5, 13, 52) });
  const verstuurd: { email: string; text: string }[] = [];
  const mails: string[] = [];
  const api = {
    get: async (path: string) => {
      if (data.apiFout) throw new Error('Helios onbereikbaar');
      if (path.startsWith('Vliegtuigen')) return { dataset: [{ ID: 224, REG_CALL: 'PH-1058 (E1)' }] };
      return { dataset: path.startsWith('Startlijst') ? data.starts ?? [START] : LEDEN };
    },
  };
  const google = {
    sendDirectMessage: async (bericht: { email: string; text: string }) => {
      if (bericht.email === data.weiger) throw new Error('geweigerd');
      verstuurd.push(bericht);
    },
  };
  const worker = new StartInfoWorker(
    { zorgVoorSessie: async () => undefined } as any, api as any, google as any, new StartInfoBuilder(),
    { sendError: async (onderwerp: string) => { mails.push(onderwerp); } } as any,
    { get: (naam: string, standaard: number) => data.config?.[naam] ?? standaard } as any,
  );
  const stuur = (voor: object | null, na: object | null, type: HeliosMqttType = 'aanpassen') =>
    worker.onStartGewijzigd(new HeliosMqttEvent(type, voor as any, na as any, 7));
  const wacht = async (ms: number) => {
    t.mock.timers.tick(ms);
    await new Promise((klaar) => setImmediate(klaar));
  };
  return { worker, verstuurd, mails, stuur, wacht };
}

test('solo vlucht: bericht na 2 minuten, zonder namen', async (t) => {
  const { verstuurd, stuur, wacht } = maak(t);
  stuur(VOOR, NA);
  await wacht(2 * MINUUT - 1);
  assert.equal(verstuurd.length, 0);
  await wacht(1);
  assert.deepEqual(verstuurd, [{ email: 'jan@example.org', text: SOLO }]);
});

test('met inzittende: beiden een bericht, met de namen; een weigering houdt de ander niet tegen', async (t) => {
  const starts = [{ ...START, INZITTENDE_ID: 2, INZITTENDENAAM_LID: 'Piet Pietersen' }];
  const tekst = `${SOLO}\nVlieger: *Jan Jansen*\nInzittende: *Piet Pietersen*`;
  const eerste = maak(t, { starts });
  eerste.stuur(VOOR, NA);
  await eerste.wacht(2 * MINUUT);
  assert.deepEqual(eerste.verstuurd, [{ email: 'jan@example.org', text: tekst }, { email: 'piet@example.org', text: tekst }]);

  t.mock.timers.reset();
  const tweede = maak(t, { starts, weiger: 'jan@example.org' });
  tweede.stuur(VOOR, NA);
  await tweede.wacht(2 * MINUUT);
  assert.deepEqual(tweede.verstuurd.map((b) => b.email), ['piet@example.org']);
});

test('inzittende die geen lid is: naam in het bericht, alleen de vlieger krijgt het', async (t) => {
  const { verstuurd, stuur, wacht } = maak(t, { starts: [{ ...START, INZITTENDENAAM: 'Gast' }] });
  stuur(VOOR, NA);
  await wacht(2 * MINUUT);
  assert.deepEqual(verstuurd, [{ email: 'jan@example.org', text: `${SOLO}\nVlieger: *Jan Jansen*\nInzittende: *Gast*` }]);
});

test('geen bericht: al geland, niet geland, andere dag, ander veld of geen aanpassing', async (t) => {
  const { verstuurd, stuur, wacht } = maak(t);
  stuur(NA, { ...NA, OPMERKINGEN: 'x' });
  stuur(VOOR, VOOR);
  stuur(VOOR, { ...NA, DATUM: '2027-06-04T00:00:00.000Z' });
  stuur(VOOR, { ...NA, VELD_ID: 902 });
  stuur(null, NA, 'toevoegen');
  stuur(NA, null, 'verwijderd');
  await wacht(10 * MINUUT);
  assert.equal(verstuurd.length, 0);
});

test('tijdens het wachten verwijderd of landing gewist: geen bericht', async (t) => {
  for (const starts of [[], [{ ...START, LANDINGSTIJD: null }]]) {
    const { verstuurd, stuur, wacht } = maak(t, { starts });
    stuur(VOOR, NA);
    await wacht(2 * MINUUT);
    assert.equal(verstuurd.length, 0);
    t.mock.timers.reset();
  }
});

test('aanpassingen tijdens het wachten: één bericht, met de laatste gegevens', async (t) => {
  const { verstuurd, stuur, wacht } = maak(t, { starts: [{ ...START, LANDINGSTIJD: '13:55' }] });
  const later = { ...NA, LANDINGSTIJD: '1970-01-01T13:55:00.000Z' };
  stuur(VOOR, NA);
  await wacht(MINUUT);
  stuur(NA, later);
  stuur(later, { ...later, OPMERKINGEN: 'x' });
  await wacht(MINUUT);
  assert.deepEqual(verstuurd, [{ email: 'jan@example.org', text: SOLO.replace('13:51', '13:55') }]);
  await wacht(10 * MINUUT);
  assert.equal(verstuurd.length, 1);
});

test('landing gewist, start verwijderd of ander veld: bericht direct uit de wachtlijst', async (t) => {
  // de nep API geeft de start nog steeds als geland terug: alleen de wachtlijst houdt het bericht tegen
  const { verstuurd, stuur, wacht } = maak(t);
  stuur(VOOR, NA);
  stuur(NA, VOOR);
  stuur(VOOR, NA);
  stuur(NA, null, 'verwijderd');
  stuur(VOOR, NA);
  stuur(NA, { ...NA, VELD_ID: 902 });
  await wacht(10 * MINUUT);
  assert.equal(verstuurd.length, 0);
});

test('landing gewist en opnieuw ingevuld: één bericht, de wachttijd begint opnieuw', async (t) => {
  const { verstuurd, stuur, wacht } = maak(t);
  stuur(VOOR, NA);
  await wacht(MINUUT);
  stuur(NA, VOOR);
  stuur(VOOR, NA);
  await wacht(MINUUT);
  assert.equal(verstuurd.length, 0);
  await wacht(MINUUT);
  assert.equal(verstuurd.length, 1);
});

test('vliegveld en wachttijd zijn instelbaar', async (t) => {
  const { verstuurd, stuur, wacht } = maak(t, {
    config: { START_INFO_VLIEGVELD_ID: 902, START_INFO_VERTRAGING_MINUTEN: 5 }, starts: [{ ...START, VELD_ID: 902 }],
  });
  stuur(VOOR, { ...NA, VELD_ID: 902 });
  await wacht(4 * MINUUT);
  assert.equal(verstuurd.length, 0);
  await wacht(MINUUT);
  assert.equal(verstuurd.length, 1);
});

test('Helios onbereikbaar: foutmail naar ICT', async (t) => {
  const { mails, stuur, wacht } = maak(t, { apiFout: true });
  stuur(VOOR, NA);
  await wacht(2 * MINUUT);
  assert.deepEqual(mails, ['Bericht over start 7 mislukt']);
});

test('de log noemt ID en REG_CALL van de start', async (t) => {
  const { worker, stuur, wacht } = maak(t);
  const regels: string[] = [];
  (worker as any).logger = { log: (regel: string) => regels.push(regel) };
  stuur(VOOR, NA);
  await wacht(0);
  stuur(NA, VOOR);
  await wacht(0);
  stuur(VOOR, NA);
  await wacht(2 * MINUUT);
  assert.deepEqual(regels, [
    'Start 7 PH-1058 (E1) geland, bericht over 2 minuten',
    'Start 7 PH-1058 (E1) is gewijzigd of verwijderd, bericht uit de wachtlijst gehaald',
    'Start 7 PH-1058 (E1) geland, bericht over 2 minuten',
    'Bericht over start 7 PH-1058 (E1) verwerkt: Jan Jansen [jan@example.org]',
  ]);
});

test('afsluiten laat geplande berichten vervallen', async (t) => {
  const { worker, verstuurd, stuur, wacht } = maak(t);
  stuur(VOOR, NA);
  worker.onApplicationShutdown();
  await wacht(2 * MINUUT);
  assert.equal(verstuurd.length, 0);
});
